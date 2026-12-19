import json
import os
import sys
from datetime import timedelta
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

# Throttle counters live in the cache; across test cases that cache is shared
# and would make unrelated tests fail. Disable rates only for the test runner.
TESTING = "test" in sys.argv

# Default DEBUG to off so a deploy that forgets to set it does not come up in
# debug mode. Local development sets DEBUG=True in backend/.env.
DEBUG = os.getenv("DEBUG", "False").lower() == "true"

# Production means "shipped without debug". Tests keep their dev fallbacks.
IS_PRODUCTION = not DEBUG and not TESTING

DEV_SECRET_KEY = "django-insecure-047&x#wcm96x(_cli0cyz1ve%t^4t3%n&k*i2iem==2b38_v1*"
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or (
    "" if IS_PRODUCTION else DEV_SECRET_KEY
)

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1,testserver").split(",")
    if host.strip()
]

# Only enable behind a reverse proxy that overwrites X-Forwarded-For; otherwise
# clients could rotate their own actor key and bypass discovery deduplication.
TRUST_X_FORWARDED_FOR = os.getenv("TRUST_X_FORWARDED_FOR", "False").lower() == "true"

# Local development is reached from a physical phone over the LAN, where the
# Host header is the machine's IP (or its .local name), not localhost. Only
# relax the check while DEBUG is on.
if DEBUG and "*" not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append("*")

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "channels",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_filters",
    # Local
    "common",
    "accounts",
    "marketplace",
    "transactions",
    "messaging",

    "subscriptions",
    "disputes",
    "trust",
    "procurement",
    "live",
    "platform_settings",
    "apps.matching_engine",
    "discovery",
    "stories",
    "reels",

]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "_reverse_ecommerce.urls"
ASGI_APPLICATION = "_reverse_ecommerce.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "_reverse_ecommerce.wsgi.application"

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}",
        conn_max_age=600,
    )
}

# SQLite is only used for local development. Its default rollback journal
# blocks every other writer while one write transaction is open, so a slow
# request fails concurrent ones with "database is locked". Enable WAL
# (readers never block the writer), wait up to 30s for a write lock instead
# of the default 5s, and start transactions as IMMEDIATE so writers queue
# instead of deadlocking on a lock upgrade. A file-backed test database is
# required because shared in-memory SQLite returns SQLITE_LOCKED immediately.
# Persistent connections are disabled so the PRAGMAs are (re)applied per
# connection.
if DATABASES["default"]["ENGINE"].endswith("sqlite3"):
    DATABASES["default"].update(
        {
            "CONN_MAX_AGE": 0,
            "OPTIONS": {
                "timeout": 30,
                "init_command": "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;",
                "transaction_mode": "IMMEDIATE",
            },
            "TEST": {"NAME": BASE_DIR / "test_db.sqlite3"},
        }
    )

# LocMem is per-process and only suitable for development. Set REDIS_URL in
# production so throttling, feed caches and settings caches are shared across
# workers and survive process restarts.
REDIS_URL = os.getenv("REDIS_URL", "")
if REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "reverse-ecommerce",
        }
    }

if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [REDIS_URL]},
        }
    }
elif TESTING or DEBUG:
    CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}
    }
else:
    # Production already requires Redis for the Celery broker. Reuse that
    # deployment service when a separate REDIS_URL is not configured.
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                "hosts": [os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0")]
            },
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

AUTH_USER_MODEL = "accounts.User"

# Web Push (VAPID). The dev defaults are throwaway test keys; a production
# deployment must supply its own pair (enforced below).
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY") or (
    ""
    if IS_PRODUCTION
    else "BDiWAWYQJ5PGosjOk9rPnFJFoK7hzq9MhjBEOQC5S3v3Yct4q5Oso2BkqZthdQNk5nSl6Z78J0s4GVP2nH2Vv5E"
)
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY") or (
    "" if IS_PRODUCTION else "6WZyMYFCBkLIzL7_l_jISR4ICBTje7AIOYm5jrSBh3s"
)
VAPID_CLAIMS_EMAIL = os.getenv("VAPID_CLAIMS_EMAIL", "no-reply@buyerdriven.com")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "accounts.authentication.AccountStatusJWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.AllowAny",
    ),
    "DEFAULT_THROTTLE_CLASSES": (),
    "DEFAULT_THROTTLE_RATES": {
        "matching_start": "10/hour",
        "matching_status": "60/minute",
        "matching_admin": "100/minute",
        "auth_login": None if TESTING else "20/minute",
        "auth_register": None if TESTING else "20/hour",
        "auth_refresh": None if TESTING else "60/minute",
        "auth_password_reset": None if TESTING else "5/hour",
        "auth_password_reset_confirm": None if TESTING else "20/hour",
        "public_search": None if TESTING else "120/minute",
        "discovery_track": None if TESTING else "120/minute",
        "presence": None if TESTING else "60/minute",
        "message_send": None if TESTING else "60/minute",
        "call_start": None if TESTING else "10/hour",
        "call_signal": None if TESTING else "120/minute",
        "call_end": None if TESTING else "60/minute",
        "call_status": None if TESTING else "120/minute",
        "offer_create": None if TESTING else "20/minute",
        "follow_toggle": None if TESTING else "60/minute",
        "story_create": None if TESTING else "20/hour",
        "story_action": None if TESTING else "240/hour",
        "story_report": None if TESTING else "10/hour",
        "reel_create": None if TESTING else "10/hour",
        "reel_action": None if TESTING else "240/hour",
        "reel_report": None if TESTING else "10/hour",
        "seller_report": None if TESTING else "10/hour",
        "subscription_create": None if TESTING else "10/hour",
        "withdrawal_otp": None if TESTING else "10/hour",
    },
    "DEFAULT_PAGINATION_CLASS": "common.pagination.StandardPagination",
    "PAGE_SIZE": 20,
    # The browsable HTML renderer is a development aid. In production it only
    # adds CPU cost and lets any caller force full HTML rendering.
    "DEFAULT_RENDERER_CLASSES": (
        "rest_framework.renderers.JSONRenderer",
    ) + ((
        "rest_framework.renderers.BrowsableAPIRenderer",
    ) if DEBUG else ()),
}

# OAuth client that Google sign-in tokens must be issued to. The default is
# the public web client id already shipped with the frontend, so local
# development keeps working; set GOOGLE_CLIENT_ID per deployment.
GOOGLE_CLIENT_ID = os.getenv(
    "GOOGLE_CLIENT_ID", "642768036963-lir8nq4nglqcaofmuul1m6ochd3agrqe.apps.googleusercontent.com"
)

PAYSTACK_SECRET_KEY = os.getenv("PAYSTACK_SK") or (
    "" if IS_PRODUCTION else "sk_test_dbc063cf662ccc4bb669c87de7b8cc168d76aa04"
)
PAYSTACK_PUBLIC_KEY = os.getenv("PAYSTACK_PK", "pk_test_e1a7164ed0bcbb3a4d0e74a9923908c1e6d70e33")
PAYSTACK_CALLBACK_URL = os.getenv("PAYSTACK_CALLBACK", "http://localhost:3000/wallet")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
# Extra origins (comma-separated) that may receive post-Paystack redirects.
# FRONTEND_URL and PAYSTACK_CALLBACK_URL origins are always allowed; anything
# else falls back to FRONTEND_URL so a crafted callback link cannot redirect
# users off-site or inject markup.
FRONTEND_ALLOWED_ORIGINS = os.getenv("FRONTEND_ALLOWED_ORIGINS", "")

# WebRTC signaling is authenticated through the existing API. Production
# deployments should configure a TURN service so peers behind restrictive
# NATs can still connect; TURN credentials are generated per user and expire.
try:
    CALL_STUN_URLS = json.loads(
        os.getenv("CALL_STUN_URLS", '["stun:stun.l.google.com:19302"]')
    )
except json.JSONDecodeError as exc:
    raise ImproperlyConfigured("CALL_STUN_URLS must be a JSON array of URLs.") from exc
if not isinstance(CALL_STUN_URLS, list) or not all(
    isinstance(url, str) and url.strip() for url in CALL_STUN_URLS
):
    raise ImproperlyConfigured("CALL_STUN_URLS must be a JSON array of non-empty URLs.")
CALL_TURN_URLS = [
    url.strip()
    for url in os.getenv("CALL_TURN_URLS", "").split(",")
    if url.strip()
]
CALL_TURN_SHARED_SECRET = os.getenv("CALL_TURN_SHARED_SECRET", "")
if bool(CALL_TURN_URLS) != bool(CALL_TURN_SHARED_SECRET):
    raise ImproperlyConfigured(
        "CALL_TURN_URLS and CALL_TURN_SHARED_SECRET must be configured together."
    )
CALL_RING_TIMEOUT_SECONDS = int(os.getenv("CALL_RING_TIMEOUT_SECONDS", "60"))
CALL_ACTIVE_TIMEOUT_SECONDS = int(os.getenv("CALL_ACTIVE_TIMEOUT_SECONDS", "120"))
if not 15 <= CALL_RING_TIMEOUT_SECONDS <= 300:
    raise ImproperlyConfigured("CALL_RING_TIMEOUT_SECONDS must be between 15 and 300.")
if not 60 <= CALL_ACTIVE_TIMEOUT_SECONDS <= 600:
    raise ImproperlyConfigured("CALL_ACTIVE_TIMEOUT_SECONDS must be between 60 and 600.")

# CORS is a browser rule, so the mobile app is unaffected either way.
# Development stays open; production only allows the configured origins
# (defaulting to FRONTEND_URL) and never combines a wildcard with credentials.
CORS_ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
if not CORS_ALLOWED_ORIGINS and IS_PRODUCTION and FRONTEND_URL:
    CORS_ALLOWED_ORIGINS = [FRONTEND_URL.rstrip("/")]
CORS_ALLOW_ALL_ORIGINS = not CORS_ALLOWED_ORIGINS and not IS_PRODUCTION
CORS_ALLOW_CREDENTIALS = not IS_PRODUCTION

if IS_PRODUCTION:
    missing_secrets = [
        name
        for name, value in (
            ("DJANGO_SECRET_KEY", SECRET_KEY),
            ("PAYSTACK_SK", PAYSTACK_SECRET_KEY),
            ("VAPID_PUBLIC_KEY", VAPID_PUBLIC_KEY),
            ("VAPID_PRIVATE_KEY", VAPID_PRIVATE_KEY),
        )
        if not value
    ]
    if missing_secrets:
        raise ImproperlyConfigured(
            "Refusing to start with DEBUG=False while these secrets are "
            f"missing: {', '.join(missing_secrets)}. Set them in the "
            "environment (see .env.example)."
        )

# URL schemes allowed to receive a post-Paystack redirect for a mobile
# checkout. ``mobile`` is the scheme registered in mobile/app.json; ``exp`` and
# ``exps`` are Expo Go during development. Anything else is rejected.
MOBILE_APP_URL_SCHEMES = os.getenv("MOBILE_APP_URL_SCHEMES", "mobile,exp,exps")

# Absolute URL of this API's Paystack callback (``/api/paystack/callback/``)
# used for mobile checkouts, which Paystack cannot redirect to a custom scheme
# directly. Leave empty to derive it from the incoming request host, which is
# correct for development over a LAN and for proxied deployments that forward
# the original host and protocol.
PAYSTACK_API_CALLBACK_URL = os.getenv("PAYSTACK_API_CALLBACK", "")

# Celery (Redis broker for production, eager for dev)
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0")
CELERY_RESULT_BACKEND = os.getenv("CELERY_RESULT_BACKEND", "redis://localhost:6379/0")
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = "UTC"
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
# Eager mode executes tasks inside the web request. It is convenient in
# development, but under production load a slow push provider would block the
# request worker (push delivery retries with backoff). Default it off whenever
# DEBUG is off; set CELERY_EAGER explicitly to override.
CELERY_TASK_ALWAYS_EAGER = (
    os.getenv("CELERY_EAGER", "True" if DEBUG else "False").lower() == "true"
)
CELERY_TASK_EAGER_PROPAGATES = True

# Email (console backend for dev, SMTP for production)
EMAIL_BACKEND = os.getenv(
    "EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.sendgrid.net")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", 587))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "True").lower() == "true"
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "noreply@buyerdriven.com")
# How long a password-reset link stays valid (seconds). One hour by default.
PASSWORD_RESET_TIMEOUT = int(os.getenv("PASSWORD_RESET_TIMEOUT", "3600"))

# Wallet of the platform account that receives escrow commission. Resolved via
# marketplace.escrow._resolve_platform_user_id() (setting → env → fee-recipient email).
PLATFORM_WALLET_USER_ID = os.getenv("PLATFORM_WALLET_USER_ID", "")
# How long an unverified escrow may sit before it is auto-cancelled (hours).
ESCROW_VERIFICATION_TIMEOUT_HOURS = int(os.getenv("ESCROW_VERIFICATION_TIMEOUT_HOURS", "48"))
# How long a fully verified escrow may wait for buyer funding (hours).
ESCROW_FUNDING_TIMEOUT_HOURS = int(os.getenv("ESCROW_FUNDING_TIMEOUT_HOURS", "48"))
# Buyer-caused nonpayment policy. Only these automatic suspensions self-restore.
BUYER_NONPAYMENT_STRIKE_LIMIT = int(os.getenv("BUYER_NONPAYMENT_STRIKE_LIMIT", "5"))
BUYER_NONPAYMENT_SUSPENSION_HOURS = int(os.getenv("BUYER_NONPAYMENT_SUSPENSION_HOURS", "48"))

# ── Matching engine integrations (Phase 12 deployment safety) ──────────────
# AI demand-intelligence provider key. Never hard-code it; empty ⇒ all AI
# provider calls no-op and the matching engine continues without AI analysis.
DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "")

from celery.schedules import crontab
CELERY_BEAT_SCHEDULE = {
    "expand-matching-thresholds": {
        "task": "apps.matching_engine.tasks.expand_threshold_task",
        "schedule": crontab(hour=3, minute=0),
    },
    "send-pending-waves": {
        "task": "apps.matching_engine.tasks.send_pending_waves",
        "schedule": crontab(minute="*/15"),
    },
    "update-trust-scores": {
        "task": "apps.matching_engine.tasks.update_trust_scores",
        "schedule": crontab(hour=2, minute=0),
    },
    "continuous-matching": {
        "task": "apps.matching_engine.tasks.continuous_matching_task",
        "schedule": crontab(minute="*/10"),
    },
    "notify-contact-expiry": {
        "task": "apps.matching_engine.tasks.notify_contact_expiry_task",
        "schedule": crontab(hour=8, minute=0),
    },
    "notify-expiring-opportunities": {
        "task": "apps.matching_engine.tasks.notify_expiring_opportunities_task",
        "schedule": crontab(minute=0, hour="*/3"),
    },
    "expire-escrow-verifications": {
        "task": "marketplace.tasks.expire_verifications_task",
        "schedule": crontab(minute="*/30"),
    },
    "restore-expired-nonpayment-suspensions": {
        "task": "accounts.tasks.restore_expired_nonpayment_suspensions_task",
        "schedule": crontab(minute="*/15"),
    },
    "purge-expired-stories": {
        "task": "stories.tasks.purge_expired_stories_task",
        "schedule": crontab(minute=15, hour="*/6"),
    },
    "purge-expired-reels": {
        "task": "reels.tasks.purge_expired_reels_task",
        "schedule": crontab(minute="*/5"),
    },
    "purge-discovery-history": {
        "task": "discovery.tasks.purge_discovery_history_task",
        "schedule": crontab(minute=45, hour=4),
    },
    "dispatch-pending-withdrawals": {
        "task": "transactions.tasks.dispatch_pending_withdrawals",
        "schedule": crontab(minute="*/2"),
    },
    "expire-unanswered-call-sessions": {
        "task": "messaging.tasks.expire_unanswered_call_sessions",
        "schedule": timedelta(seconds=15),
    },
    "reconcile-pending-withdrawals": {
        "task": "transactions.tasks.reconcile_pending_withdrawals",
        "schedule": crontab(minute="*/5"),
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=1),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}
