from django.utils import timezone

from .models import LoginLog, RiskAlert, UserRisk


def check_suspicious_login(email_used: str, ip_address: str | None) -> None:
    now = timezone.now()
    window_15m = now - timezone.timedelta(minutes=15)

    failed_email = LoginLog.objects.filter(
        email_used=email_used, status="failed", created_at__gte=window_15m
    ).count()

    if failed_email >= 5:
        from django.contrib.auth import get_user_model
        User = get_user_model()
        try:
            user = User.objects.get(email=email_used)
            risk, _ = UserRisk.objects.get_or_create(user=user)
            if risk.risk_score < 30:
                risk.risk_score = 30
                risk.save()
            RiskAlert.objects.get_or_create(
                user=user,
                title="Suspicious Login Pattern",
                severity=RiskAlert.Severity.HIGH,
                status=RiskAlert.Status.OPEN,
                defaults={
                    "description": (
                        f"{failed_email} failed login attempts detected for this account "
                        f"in the last 15 minutes (last IP: {ip_address or 'unknown'})."
                    ),
                },
            )
        except User.DoesNotExist:
            pass

    if ip_address:
        failed_ip = LoginLog.objects.filter(
            ip_address=ip_address, status="failed", created_at__gte=window_15m
        ).count()

        if failed_ip >= 10:
            RiskAlert.objects.get_or_create(
                user=None,
                title="Suspicious Login Pattern (IP-based)",
                severity=RiskAlert.Severity.MEDIUM,
                status=RiskAlert.Status.OPEN,
                defaults={
                    "description": (
                        f"{failed_ip} failed login attempts from IP {ip_address} "
                        f"in the last 15 minutes."
                    ),
                },
            )
