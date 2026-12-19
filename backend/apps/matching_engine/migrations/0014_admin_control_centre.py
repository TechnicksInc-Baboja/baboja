"""Phase 10: admin matching control centre.

- MatchingConfig: wave settings (threshold_reduction, reminder_policy,
  min_threshold_policy), global evaluation toggles, supplier eligibility
  controls and the admin permission declarations.
- New AdminActionLog / DemandSellerExclusion / AiEmbeddingError models.
- DemandStateLog gains matching_failed / admin_intervention events.
"""
import decimal

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("matching_engine", "0013_notificationdispatch"),
    ]

    operations = [
        migrations.AddField(
            model_name="matchingconfig",
            name="threshold_reduction",
            field=models.DecimalField(default=decimal.Decimal("0.05"), decimal_places=2, max_digits=3,
                                      help_text="Threshold reduction per expansion (percentage points as a fraction, e.g. 0.05 = 5pp)"),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="reminder_policy",
            field=models.CharField(default="none", max_length=20,
                                   choices=[("none", "No reminders"), ("single", "One reminder after the response window"), ("repeated", "Reminder on every expansion")]),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="min_threshold_policy",
            field=models.CharField(default="keep_matching", max_length=20,
                                   choices=[("keep_matching", "Keep running waves at the minimum threshold"), ("cancel_matching", "Stop matching when the minimum threshold is reached")]),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="capacity_evaluation_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="geographic_evaluation_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="reputation_ranking_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="min_trust_score",
            field=models.DecimalField(default=decimal.Decimal("0.00"), decimal_places=2, max_digits=5,
                                      help_text="Minimum trust score for matching eligibility (0 = off)"),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="require_identity_verified",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="restricted_regions",
            field=models.CharField(blank=True, default="", max_length=500,
                                   help_text="Comma-separated regions/locations. When set, a seller must cover at least one of them (or nationwide) to be matched. Empty = no platform-level restriction."),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="require_capacity_data",
            field=models.BooleanField(default=False,
                                      help_text="When enabled, sellers who never declared any fulfilment capacity are excluded from matching"),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="partial_fulfilment_default",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="matchingconfig",
            name="weight_availability",
            field=models.DecimalField(default=decimal.Decimal("0.00"), decimal_places=2, max_digits=3),
        ),
        # The custom permissions must be part of the historical model
        # state (AlterModelOptions) or the post-migrate permission
        # creation never sees them.
        migrations.AlterModelOptions(
            name="matchingconfig",
            options={
                "permissions": (
                    ("configure_matching", "Can configure the matching engine"),
                    ("override_matching", "Can apply sensitive matching overrides"),
                    ("view_matching_analytics", "Can view matching analytics"),
                ),
                "verbose_name": "Matching Configuration",
                "verbose_name_plural": "Matching Configuration",
            },
        ),
        migrations.AlterField(
            model_name="demandstatelog",
            name="event",
            field=models.CharField(choices=[
                ("created", "Created"),
                ("matching_started", "Matching Started"),
                ("matching_completed", "Matching Completed"),
                ("seller_notified", "Seller Notified"),
                ("offer_received", "Offer Received"),
                ("wave_sent", "Wave Sent"),
                ("matched", "Matched"),
                ("accepted", "Accepted"),
                ("expired", "Expired"),
                ("cancelled", "Cancelled"),
                ("auto_closed", "Auto Closed"),
                ("paused", "Paused"),
                ("resumed", "Resumed"),
                ("ai_interpretation_applied", "AI Interpretation Applied"),
                ("ai_interpretation_pending", "AI Interpretation Awaiting Confirmation"),
                ("ai_interpretation_failed", "AI Interpretation Failed"),
                ("matching_failed", "Matching Run Failed"),
                ("admin_intervention", "Admin Intervention"),
            ], max_length=30),
        ),
        migrations.CreateModel(
            name="AdminActionLog",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("action", models.CharField(db_index=True, max_length=60)),
                ("target_type", models.CharField(blank=True, default="", max_length=40)),
                ("target_id", models.CharField(blank=True, default="", max_length=60)),
                ("reason", models.TextField(blank=True, default="")),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("admin", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                            related_name="matching_admin_actions",
                                            to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ("-created_at",),
                "verbose_name_plural": "Admin action logs",
            },
        ),
        migrations.CreateModel(
            name="DemandSellerExclusion",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("demand_id", models.IntegerField(db_index=True)),
                ("seller_id", models.IntegerField(db_index=True)),
                ("reason", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("excluded_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT,
                                                  related_name="matching_demand_exclusions",
                                                  to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ("-created_at",),
                "verbose_name_plural": "Demand seller exclusions",
                "unique_together": {("demand_id", "seller_id")},
            },
        ),
        migrations.CreateModel(
            name="AiEmbeddingError",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("backend", models.CharField(max_length=60)),
                ("context", models.CharField(default="other", max_length=20,
                                             choices=[("demand", "Demand"), ("seller", "Seller"), ("other", "Other")])),
                ("ref_id", models.IntegerField(blank=True, null=True)),
                ("message", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "ordering": ("-created_at",),
                "verbose_name_plural": "AI embedding errors",
            },
        ),
    ]
