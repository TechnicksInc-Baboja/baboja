from datetime import timedelta
from decimal import Decimal
from random import choice, randint, uniform

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from trust.models import LoginLog, RiskActivityLog, RiskAlert, UserRisk

User = get_user_model()


class Command(BaseCommand):
    help = "Seed risk data (UserRisk, LoginLog, RiskAlert, RiskActivityLog) for testing"

    def handle(self, *args, **options):
        users = list(User.objects.all())
        if not users:
            self.stdout.write(self.style.WARNING("No users found. Nothing to seed."))
            return

        admin = users[0]
        now = timezone.now()

        risk_statuses = ["none", "pending", "investigating", "clear", "escalated"]
        severities = ["low", "medium", "high", "critical"]

        created_risk = 0
        created_logins = 0
        created_alerts = 0
        created_logs = 0

        for user in users:
            if hasattr(user, "risk_profile"):
                continue
            risk_score = round(uniform(0, 95), 2)
            status = choice(risk_statuses)
            flagged_at = now - timedelta(days=randint(0, 30)) if status != "none" else None
            UserRisk.objects.create(
                user=user,
                risk_score=Decimal(str(risk_score)),
                investigation_status=status,
                flagged_at=flagged_at,
                flagged_by=admin if flagged_at else None,
                investigation_note=choice([
                    "", "Multiple failed login attempts", "Suspicious activity detected",
                    "Review required", "Flagged for verification",
                ]),
                last_reviewed_at=now - timedelta(days=randint(0, 14)) if status == "clear" else None,
                last_reviewed_by=admin if status == "clear" else None,
                multiple_accounts_detected=choice([True, False]),
                excessive_disputes=choice([True, False]),
            )
            created_risk += 1

            # Login logs (mix of success/failure)
            for _ in range(randint(1, 5)):
                LoginLog.objects.create(
                    user=user,
                    email_used=user.email,
                    ip_address=f"192.168.{randint(0,255)}.{randint(1,254)}",
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0",
                    status=choice(["success", "success", "success", "failed"]),
                    created_at=now - timedelta(hours=randint(0, 48)),
                )
                created_logins += 1

            # Risk alerts for flagged users
            if status != "none" and randint(0, 2) == 0:
                alert = RiskAlert.objects.create(
                    user=user,
                    title=choice([
                        f"High risk score ({risk_score})",
                        "Suspicious login pattern",
                        "Multiple accounts detected",
                        "Excessive dispute activity",
                        "Unusual transaction volume",
                    ]),
                    description=f"Automated risk alert for {user.email}",
                    severity=choice(severities),
                    status=choice(["open", "open", "open", "acknowledged", "resolved"]),
                    created_at=now - timedelta(days=randint(0, 7)),
                )
                created_alerts += 1

                if alert.status in ("acknowledged", "resolved"):
                    alert.resolved_by = admin
                    alert.resolved_at = now - timedelta(hours=randint(1, 12))
                    alert.save()

            # Activity logs for some
            if randint(0, 1) == 0:
                RiskActivityLog.objects.create(
                    user=user,
                    action=choice(["flag", "review", "investigate", "mark_safe", "note"]),
                    performed_by=admin,
                    note=f"Seeded activity for {user.email}",
                    created_at=now - timedelta(days=randint(0, 14)),
                )
                created_logs += 1

        self.stdout.write(self.style.SUCCESS(
            f"Risk data seeded: {created_risk} profiles, {created_logins} login logs, "
            f"{created_alerts} alerts, {created_logs} activity logs"
        ))
