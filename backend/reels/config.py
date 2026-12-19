from decimal import Decimal, InvalidOperation

from platform_settings.models import PlatformSetting

REEL_EXPIRY_SETTING_KEY = "reel_expiry_hours"
DEFAULT_REEL_EXPIRY_HOURS = 24
MIN_REEL_EXPIRY_HOURS = 1
MAX_REEL_EXPIRY_HOURS = 8760


def parse_reel_expiry_hours(value):
    if isinstance(value, bool):
        raise ValueError("Reel expiry must be a whole number of hours.")

    try:
        hours = Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Reel expiry must be a whole number of hours.") from exc

    if not hours.is_finite() or hours != hours.to_integral_value():
        raise ValueError("Reel expiry must be a whole number of hours.")

    hours = int(hours)
    if not MIN_REEL_EXPIRY_HOURS <= hours <= MAX_REEL_EXPIRY_HOURS:
        raise ValueError(
            f"Reel expiry must be between {MIN_REEL_EXPIRY_HOURS} "
            f"and {MAX_REEL_EXPIRY_HOURS} hours."
        )
    return hours


def get_reel_expiry_hours():
    value = PlatformSetting.get_value(
        REEL_EXPIRY_SETTING_KEY, DEFAULT_REEL_EXPIRY_HOURS,
    )
    try:
        return parse_reel_expiry_hours(value)
    except ValueError:
        return DEFAULT_REEL_EXPIRY_HOURS
