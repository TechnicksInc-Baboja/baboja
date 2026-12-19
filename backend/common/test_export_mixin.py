import csv
import json

from django.test import TestCase
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

from marketplace.models import Category

from .export_mixin import AdminExportMixin


class CategoryExportView(AdminExportMixin):
    export_model = Category
    export_fields = ("id", "name")
    export_headers = ("ID", "Name")
    export_filename = "categories"


class AdminExportStreamingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        Category.objects.create(name="Clothing", slug="clothing")
        Category.objects.create(name="Electronics", slug="electronics")

    def _response(self, fmt):
        request = Request(APIRequestFactory().get("/export/", {"fmt": fmt}))
        return CategoryExportView().get(request)

    def test_csv_stream_preserves_headers_rows_and_attachment_name(self):
        response = self._response("csv")
        content = b"".join(response.streaming_content).decode("utf-8")
        rows = list(csv.reader(content.splitlines()))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Disposition"], 'attachment; filename="categories.csv"')
        self.assertEqual(rows[0], ["ID", "Name"])
        self.assertEqual([row[1] for row in rows[1:]], ["Clothing", "Electronics"])

    def test_json_stream_preserves_array_response_shape(self):
        response = self._response("json")
        content = b"".join(response.streaming_content).decode("utf-8")
        payload = json.loads(content)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertEqual([row["name"] for row in payload], ["Clothing", "Electronics"])
