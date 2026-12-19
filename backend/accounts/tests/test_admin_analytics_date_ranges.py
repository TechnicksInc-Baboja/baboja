from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

User = get_user_model()


class AdminAnalyticsDateRangeTests(APITestCase):
    def setUp(self):
        admin = User.objects.create_superuser(
            email="analytics-range-admin@test.com",
            username="analytics-range-admin",
            password="testpass123",
        )
        self.client.force_authenticate(user=admin)

    def test_monthly_chart_endpoints_handle_ranges_starting_on_day_thirty(self):
        endpoints = (
            "/api/admin/analytics/demands/",
            "/api/admin/analytics/offers/",
            "/api/admin/analytics/wallets/",
            "/api/admin/analytics/users/",
            "/api/admin/analytics/conversion/",
        )
        params = {
            "period": "monthly",
            "from": "2026-01-30",
            "to": "2026-12-30",
        }
        expected_months = [
            "2026-01", "2026-02", "2026-03", "2026-04",
            "2026-05", "2026-06", "2026-07", "2026-08",
            "2026-09", "2026-10", "2026-11", "2026-12",
        ]

        for endpoint in endpoints:
            with self.subTest(endpoint=endpoint):
                response = self.client.get(endpoint, params)

                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(
                    [row["key"] for row in response.data["data"]],
                    expected_months,
                )
