"""Phase 12 — trust scoring (item 8).

Covers the trust engine itself, the periodic task, the min-trust-score
eligibility floor, the trust decay policy, and the admin manual-trust
endpoint: none of these had direct coverage before Phase 12.
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from accounts.models import SellerProfile
from marketplace.models import BuyerRequest, Category, Offer

from ..models import (DemandMatchState, MatchingConfig, SellerMatchingStatus,
                      SellerTrustScore, TrustSnapshot)
from ..selectors import get_demand_data, get_matching_config
from ..services import eligibility as el
from ..services.trust_engine import TrustEngine
from ..tasks import update_trust_scores

User = get_user_model()


def _force_celery_eager():
    try:
        from celery import current_app
        current_app.conf.task_always_eager = True
        current_app.conf.task_eager_propagates = True
    except ImportError:
        pass


_ENABLE_EAGER = None


def setUpModule():
    global _ENABLE_EAGER
    try:
        import celery  # noqa: F401
        _force_celery_eager()
        _ENABLE_EAGER = True
    except ImportError:
        _ENABLE_EAGER = False


def tearDownModule():
    if _ENABLE_EAGER:
        try:
            from celery import current_app
            from django.conf import settings as dj_settings
            current_app.conf.task_always_eager = getattr(
                dj_settings, "CELERY_TASK_ALWAYS_EAGER", True)
            current_app.conf.task_eager_propagates = getattr(
                dj_settings, "CELERY_TASK_EAGER_PROPAGATES", True)
        except ImportError:
            pass


class TrustEngineBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="trust-buyer@test.com", password="x", username="trust-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="TrustCat",
                                               slug="trust-cat-p12")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Trust demand",
            budget=Decimal("800.00"), location="Lagos")
        cls.seller = User.objects.create_user(
            email="trust-seller@test.com", password="x",
            username="trust-seller", is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.seller)
        cls.idle_seller = User.objects.create_user(
            email="trust-idle@test.com", password="x",
            username="trust-idle", is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.idle_seller)
        # Ensure the singleton MatchingConfig row exists so tests that
        # tweak it via update() always have a row to update.
        get_matching_config()


class TrustEngineComputeTests(TrustEngineBase):
    """compute_for_seller persists to both the audit trail and canonical
    store, and the returned score is always a valid 0–100 value."""

    def test_compute_writes_snapshot_and_canonical_row(self):
        score = TrustEngine().compute_for_seller(self.seller.id)
        self.assertTrue(0 <= float(score) <= 100)

        self.assertEqual(TrustSnapshot.objects.filter(
            seller_id=self.seller.id).count(), 1)
        snapshot = TrustSnapshot.objects.get(seller_id=self.seller.id)
        self.assertEqual(Decimal(str(snapshot.total_score)),
                         Decimal(str(score)))
        self.assertIn("score", snapshot.factors)

        canonical = SellerTrustScore.objects.get(seller_id=self.seller.id)
        self.assertEqual(Decimal(str(canonical.trust_score)),
                         Decimal(str(score)))

    def test_recompute_upserts_canonical_keeps_snapshot_history(self):
        TrustEngine().compute_for_seller(self.seller.id)
        TrustEngine().compute_for_seller(self.seller.id)
        self.assertEqual(TrustSnapshot.objects.filter(
            seller_id=self.seller.id).count(), 2)
        self.assertEqual(
            SellerTrustScore.objects.filter(seller_id=self.seller.id).count(),
            1)

    def test_computed_score_tracks_completed_orders(self):
        """A seller with completed (escrow-released) orders scores at
        least as high as a comparable idle seller."""
        # Give the seller a completed order in the same category.
        from marketplace.models import (Escrow, EscrowStatus, Order,
                                        OrderStatus)
        offer = Offer.objects.create(
            buyer_request=self.demand, seller=self.seller,
            offered_price=Decimal("100.00"), message="ok", delivery_days=2)
        order = Order.objects.create(
            buyer=self.buyer, seller=self.seller, offer=offer,
            buyer_request=self.demand, total_amount=Decimal("100.00"))
        order.status = OrderStatus.COMPLETED
        order.save()
        escrow = Escrow.objects.create(order=order, amount=Decimal("100.00"))
        escrow.status = EscrowStatus.RELEASED
        escrow.save()

        completed_score = TrustEngine().compute_for_seller(self.seller.id)
        idle_score = TrustEngine().compute_for_seller(self.idle_seller.id)
        self.assertGreaterEqual(float(completed_score), float(idle_score))

    def test_compute_all_sellers_returns_list(self):
        results = TrustEngine().compute_all_sellers(
            [self.seller.id, self.idle_seller.id])
        self.assertEqual({r["seller_id"] for r in results},
                         {self.seller.id, self.idle_seller.id})


class TrustDecayTests(TrustEngineBase):
    """`decay_old_snapshots` removes only snapshots past the configured
    retention window — historical rows inside the window must survive."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()

    def _old_snapshot(self):
        snapshot = TrustSnapshot.objects.create(
            seller_id=self.seller.id, total_score=10)
        snapshot.computed_at = timezone.now() - timedelta(days=400)
        snapshot.save()
        return snapshot

    def test_old_snapshots_decay_after_window(self):
        old = self._old_snapshot()
        fresh = TrustSnapshot.objects.create(
            seller_id=self.seller.id, total_score=50)
        MatchingConfig.objects.update(trust_score_decay_days=90)
        deleted = TrustEngine().decay_old_snapshots()
        self.assertGreaterEqual(deleted, 1)
        self.assertFalse(TrustSnapshot.objects.filter(pk=old.pk).exists())
        self.assertTrue(TrustSnapshot.objects.filter(pk=fresh.pk).exists())

    def test_decay_window_is_configurable(self):
        old = self._old_snapshot()
        MatchingConfig.objects.update(trust_score_decay_days=500)
        deleted = TrustEngine().decay_old_snapshots()
        self.assertEqual(deleted, 0)
        self.assertTrue(TrustSnapshot.objects.filter(pk=old.pk).exists())
        MatchingConfig.objects.update(trust_score_decay_days=90)


class MinTrustScoreGateTests(TrustEngineBase):
    """The configured floor can only ever exclude; a trusted-lower score
    never disqualifies anyone absent the config, and admin flags still
    take precedence."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.low_trust = User.objects.create_user(
            email="trust-low@test.com", password="x",
            username="trust-low", is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.low_trust)

    def test_no_floor_when_min_trust_score_zero(self):
        config = get_matching_config()
        self.assertEqual(float(config.get("min_trust_score") or 0), 0.0)
        SellerTrustScore.objects.create(
            seller_id=self.low_trust.id, trust_score=1)
        ineligible = el.get_ineligible_seller_ids(
            [self.low_trust.id], get_demand_data(self.demand.id))
        self.assertNotIn(self.low_trust.id, ineligible)

    def test_below_floor_excluded(self):
        SellerTrustScore.objects.create(
            seller_id=self.low_trust.id, trust_score=20)
        config = get_matching_config()
        config["min_trust_score"] = 50
        ineligible = el.get_ineligible_seller_ids(
            [self.low_trust.id, self.idle_seller.id],
            get_demand_data(self.demand.id), config)
        self.assertEqual(
            ineligible.get(self.low_trust.id), "below_min_trust")
        # A seller with no trust row at all is not excluded (cannot prove).
        self.assertNotIn(self.idle_seller.id, ineligible)

    def test_floor_excludes_even_a_whitelisted_flagged_seller(self):
        """The floor is orthogonal to the admin whitelist: it excludes."""
        SellerTrustScore.objects.create(
            seller_id=self.low_trust.id, trust_score=5)
        SellerMatchingStatus.objects.create(
            seller_id=self.low_trust.id, banned=True, whitelisted=True)
        config = get_matching_config()
        config["min_trust_score"] = 50
        ineligible = el.get_ineligible_seller_ids(
            [self.low_trust.id], get_demand_data(self.demand.id), config)
        self.assertEqual(
            ineligible.get(self.low_trust.id), "below_min_trust")


class UpdateTrustScoresTaskTests(TrustEngineBase):
    def test_task_computes_for_scored_sellers(self):
        from ..models import ScoreRecord
        ScoreRecord.objects.create(
            demand_id=self.demand.id, seller_id=self.seller.id,
            buyer_id=self.buyer.id, total_score=Decimal("70.00"))
        result = update_trust_scores.apply().get()
        self.assertEqual(result["computed"], 1)
        self.assertEqual(result["decayed"], 0)
        self.assertTrue(SellerTrustScore.objects.filter(
            seller_id=self.seller.id).exists())

    def test_task_with_no_scored_sellers_is_a_noop(self):
        result = update_trust_scores.apply().get()
        self.assertEqual(
            {k: result[k] for k in ("computed", "decayed")},
            {"computed": 0, "decayed": 0})


class ManualTrustAdjustTests(TrustEngineBase):
    """AdminTrustAdjustView: wrote nothing here that could bypass the
    permission model — regular users and non-config staff are rejected."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.url = "/api/admin/matching/seller/trust/adjust/"

    @staticmethod
    def _staff_with_override(user_name):
        from django.contrib.auth.models import Permission
        staff = User.objects.create_user(
            email=f"{user_name}@test.com", password="x", username=user_name,
            is_staff=True)
        staff.user_permissions.add(
            *[Permission.objects.get(codename=code)
              for code in ("override_matching", "configure_matching")])
        return staff

    def test_manual_score_recorded_for_admin(self):
        admin = self._staff_with_override("trust-admin")
        from rest_framework.test import APIClient
        client = APIClient()
        # Django's IsAdminUser honors force_authenticate via session flag.
        admin.is_superuser = True
        admin.save()
        client.force_authenticate(user=admin)
        res = client.post(self.url, {
            "seller_id": self.seller.id, "trust_score": "88.50",
            "reason": "phase12 manual adjustment"}, format="json")
        self.assertEqual(res.status_code, 200, res.content[:300])
        row = SellerTrustScore.objects.get(seller_id=self.seller.id)
        self.assertEqual(Decimal(str(row.trust_score)), Decimal("88.50"))
        # The adjustment left an audit trail: a manual snapshot with the
        # admin id on it.
        snap = TrustSnapshot.objects.filter(seller_id=self.seller.id).first()
        self.assertTrue(snap.factors.get("manual_override"))
        self.assertEqual(snap.factors.get("admin_id"), admin.id)
        # AdminActionLog row exists for the intervention.
        from ..models import AdminActionLog
        self.assertTrue(AdminActionLog.objects.filter(
            action="adjust_trust_score", target_id=self.seller.id).exists())

    def test_score_clamped_and_invalid_payload_rejected(self):
        admin = self._staff_with_override("trust-admin3")
        admin.is_superuser = True
        admin.save()
        from rest_framework.test import APIClient
        client = APIClient()
        client.force_authenticate(user=admin)
        res = client.post(self.url, {
            "seller_id": self.seller.id, "trust_score": "150"}, format="json")
        self.assertEqual(res.status_code, 400)
        res = client.post(self.url, {"trust_score": "50"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_non_admin_cannot_adjust_trust(self):
        from rest_framework.test import APIClient
        client = APIClient()
        client.force_authenticate(user=self.buyer)  # plain buyer
        res = client.post(self.url, {
            "seller_id": self.seller.id, "trust_score": "1.00"}, format="json")
        self.assertIn(res.status_code, (401, 403))
        # Anonymous cannot either.
        anon = APIClient()
        res2 = anon.post(self.url, {"seller_id": self.seller.id,
                                    "trust_score": "1.00"}, format="json")
        self.assertIn(res2.status_code, (401, 403))
