from decimal import Decimal, InvalidOperation

from rest_framework.exceptions import ValidationError

from .models import PlatformSetting

COMMISSION_TIER_THRESHOLD = Decimal("5000.00")

FEE_SETTING_DEFAULTS = {
    "platform_commission_fee": {
        "value": "1.00",
        "value_type": "decimal",
        "label": "Commission flat fee (up to ₦5,000)",
    },
    "platform_commission_percent": {
        "value": "2.00",
        "value_type": "decimal",
        "label": "Commission percentage (above ₦5,000)",
    },
    "wallet_contact_fee": {
        "value": "500.00",
        "value_type": "decimal",
        "label": "Seller Contact Access Fee",
    },
    "wallet_contact_duration_days": {
        "value": "3",
        "value_type": "decimal",
        "label": "Seller Contact Access Duration (Days)",
    },
    "buyer_contact_fee": {
        "value": "500.00",
        "value_type": "decimal",
        "label": "Buyer Contact Access Fee",
    },
    "buyer_contact_duration_days": {
        "value": "3",
        "value_type": "decimal",
        "label": "Buyer Contact Access Duration (Days)",
    },
    "wallet_admin_credit_fee_percent": {
        "value": "1.00",
        "value_type": "decimal",
        "label": "Admin Credit Fee (%)",
    },
    "reel_seller_post_fee": {
        "value": "200.00",
        "value_type": "decimal",
        "label": "Seller Reel Posting Fee",
    },
    "reel_comment_access_fee": {
        "value": "200.00",
        "value_type": "decimal",
        "label": "Reel Comment Access Fee",
    },
    "reel_comment_access_hours": {
        "value": "24",
        "value_type": "decimal",
        "label": "Reel Comment Access Duration (Hours)",
    },
    "reel_expiry_hours": {
        "value": "24",
        "value_type": "decimal",
        "label": "Seller Reel Visibility Duration (Hours)",
    },
}

MONEY_SETTING_KEYS = {
    "platform_commission_fee",
    "wallet_contact_fee",
    "buyer_contact_fee",
    "reel_seller_post_fee",
    "reel_comment_access_fee",
}
PERCENT_SETTING_KEYS = {
    "platform_commission_percent",
    "wallet_admin_credit_fee_percent",
}
DURATION_SETTING_KEYS = {
    "wallet_contact_duration_days",
    "buyer_contact_duration_days",
    "reel_comment_access_hours",
    "reel_expiry_hours",
}
COMMISSION_SETTING_KEYS = {
    "platform_commission_fee",
    "platform_commission_percent",
}


def _decimal(value, key):
    if isinstance(value, bool):
        raise ValueError("Enter a valid decimal amount.")
    try:
        amount = Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Enter a valid decimal amount.") from exc
    if not amount.is_finite() or amount < 0:
        raise ValueError("Amount must be finite and non-negative.")
    try:
        if amount.quantize(Decimal("0.01")) != amount:
            raise ValueError("Use no more than two decimal places.")
    except InvalidOperation as exc:
        raise ValueError("Amount exceeds the supported precision.") from exc
    if key in PERCENT_SETTING_KEYS and amount >= 100:
        raise ValueError("Percentage must be less than 100.")
    return format(amount, ".2f")


def _duration(value, key):
    if isinstance(value, bool):
        raise ValueError("Duration must be a positive whole number.")
    try:
        duration = int(str(value).strip())
    except (OverflowError, TypeError, ValueError) as exc:
        raise ValueError("Duration must be a positive whole number.") from exc
    if duration < 1 or str(value).strip() != str(duration):
        raise ValueError("Duration must be a positive whole number.")
    if key == "reel_expiry_hours" and duration > 8760:
        raise ValueError("Seller Reel visibility must be between 1 and 8760 hours.")
    if key == "reel_comment_access_hours" and duration > 8760:
        raise ValueError("Reel comment access must be between 1 and 8760 hours.")
    return str(duration)


def validate_fee_updates(updates):
    normalized = {}
    errors = {}
    for key, value in updates.items():
        if key not in FEE_SETTING_DEFAULTS:
            continue
        try:
            if key in MONEY_SETTING_KEYS or key in PERCENT_SETTING_KEYS:
                normalized[key] = _decimal(value, key)
            elif key in DURATION_SETTING_KEYS:
                normalized[key] = _duration(value, key)
        except ValueError as exc:
            errors[key] = str(exc)
    if errors:
        raise ValidationError({"settings": errors})
    return normalized


def get_setting_decimal(key, default=None):
    if default is None:
        default = FEE_SETTING_DEFAULTS[key]["value"]
    value = PlatformSetting.get_value(key, default)
    try:
        return Decimal(_decimal(value, key))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"The {key} fee setting is invalid.") from exc


def get_setting_duration(key, default=None):
    if default is None:
        default = FEE_SETTING_DEFAULTS[key]["value"]
    value = PlatformSetting.get_value(key, default)
    try:
        return int(_duration(value, key))
    except (OverflowError, TypeError, ValueError) as exc:
        raise ValueError(f"The {key} duration setting is invalid.") from exc


def ensure_fee_settings():
    defaults = {
        key: dict(setting)
        for key, setting in FEE_SETTING_DEFAULTS.items()
    }
    defaults["buyer_contact_fee"]["value"] = str(
        PlatformSetting.get_value(
            "buyer_contact_fee",
            PlatformSetting.get_value("wallet_contact_fee", "500.00"),
        )
    )
    defaults["buyer_contact_duration_days"]["value"] = str(
        PlatformSetting.get_value(
            "buyer_contact_duration_days",
            PlatformSetting.get_value("wallet_contact_duration_days", "3"),
        )
    )
    settings = []
    for key, values in defaults.items():
        setting, _ = PlatformSetting.objects.get_or_create(
            key=key,
            defaults={"key": key, **values},
        )
        settings.append(setting)
    return settings
