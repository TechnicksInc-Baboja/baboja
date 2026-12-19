import csv
import json

from django.core.serializers.json import DjangoJSONEncoder
from django.http import StreamingHttpResponse


class AdminExportMixin:
    export_model = None
    export_fields = []
    export_headers = []
    export_filename = "export"

    def get(self, request):
        fmt = request.query_params.get("fmt", "csv")
        qs = self.get_export_queryset()
        qs = self.filter_export_queryset(qs, request)

        if fmt == "json":
            return self._json_response(qs)
        return self._csv_response(qs)

    def get_export_queryset(self):
        return self.export_model.objects.all()

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search and hasattr(self.export_model, "search_fields"):
            from django.db.models import Q
            query = Q()
            for field in self.export_model.search_fields:
                query |= Q(**{f"{field}__icontains": search})
            if query:
                qs = qs.filter(query)
        date_from = request.query_params.get("date_from", "").strip()
        if date_from and hasattr(self.export_model, "created_at"):
            qs = qs.filter(created_at__gte=date_from)
        date_to = request.query_params.get("date_to", "").strip()
        if date_to and hasattr(self.export_model, "created_at"):
            qs = qs.filter(created_at__lte=date_to)
        return qs

    def _csv_response(self, qs):
        rows = qs.values_list(*self.export_fields)[:10000].iterator(chunk_size=1000)
        response = StreamingHttpResponse(content_type="text/csv")
        response["Content-Disposition"] = f'attachment; filename="{self.export_filename}.csv"'

        class Echo:
            def write(self, value):
                return value

        writer = csv.writer(Echo())

        def stream_rows():
            yield writer.writerow(self.export_headers)
            for row in rows:
                yield writer.writerow([str(value) if value is not None else "" for value in row])

        response.streaming_content = stream_rows()
        return response

    def _json_response(self, qs):
        rows = qs.values(*self.export_fields)[:10000].iterator(chunk_size=1000)

        def stream_rows():
            yield "["
            for index, row in enumerate(rows):
                if index:
                    yield ","
                yield json.dumps(row, cls=DjangoJSONEncoder, ensure_ascii=False)
            yield "]"

        return StreamingHttpResponse(
            stream_rows(), content_type="application/json"
        )
