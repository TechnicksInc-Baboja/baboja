import logging
from datetime import timedelta

from django.utils import timezone

from ..models import MatchingConfig, SellerTrustScore, TrustSnapshot
from ..selectors import get_matching_config, get_seller_trust_inputs
from .scoring import compute_trust_score

logger = logging.getLogger(__name__)


class TrustEngine:
    """Computes seller trust scores using deterministic formula.
    
    Writes to:
      - TrustSnapshot (historical audit trail, one per computation)
      - SellerTrustScore (canonical current score, upserted)
    """

    def get_latest_snapshot(self, seller_id):
        return TrustSnapshot.objects.filter(
            seller_id=seller_id
        ).order_by("-computed_at").first()

    def get_canonical(self, seller_id):
        return SellerTrustScore.objects.filter(seller_id=seller_id).first()

    def compute_for_seller(self, seller_id):
        """Compute, persist to both models, and return the score."""
        inputs = get_seller_trust_inputs(seller_id)
        config = get_matching_config()
        score = compute_trust_score(inputs, weights=config)

        TrustSnapshot.objects.create(
            seller_id=seller_id,
            total_score=score,
            completed_orders=inputs.get("completed_orders", 0),
            avg_response_time_hours=None,
            dispute_rate=inputs.get("dispute_count", 0),
            factors={
                "positive_reviews": inputs.get("positive_reviews", 0),
                "negative_reviews": inputs.get("negative_reviews", 0),
                "fraud_flags": inputs.get("fraud_flags", 0),
                "cancellation_rate": inputs.get("cancellation_rate", 0),
                "is_verified": inputs.get("is_verified", False),
                "score": score,
            },
        )

        SellerTrustScore.objects.update_or_create(
            seller_id=seller_id,
            defaults={
                "trust_score": score,
                "positive_reviews": inputs.get("positive_reviews", 0),
                "negative_reviews": inputs.get("negative_reviews", 0),
                "fraud_flags": inputs.get("fraud_flags", 0),
                "completed_orders": inputs.get("completed_orders", 0),
                "dispute_count": inputs.get("dispute_count", 0),
            },
        )

        return score

    def compute_all_sellers(self, seller_ids):
        """Compute trust for a list of seller IDs."""
        results = []
        for sid in seller_ids:
            score = self.compute_for_seller(sid)
            results.append({"seller_id": sid, "score": score})
        return results

    def decay_old_snapshots(self):
        """Remove historical snapshots older than configured threshold."""
        config = MatchingConfig.objects.first()
        days = config.trust_score_decay_days if config else 90
        cutoff = timezone.now() - timedelta(days=days)
        count, _ = TrustSnapshot.objects.filter(computed_at__lt=cutoff).delete()
        return count
