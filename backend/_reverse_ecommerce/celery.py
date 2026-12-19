import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "_reverse_ecommerce.settings")

app = Celery("reverse_ecommerce")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
