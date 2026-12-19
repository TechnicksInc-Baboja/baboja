import django_filters
from rest_framework.exceptions import ValidationError

from .models import BuyerRequest, Category, CategoryAttribute
from .category_tree import get_active_category_descendant_ids


class BuyerRequestFilter(django_filters.FilterSet):
    category = django_filters.NumberFilter(method="filter_category")
    category_slug = django_filters.CharFilter(method="filter_category_slug")
    location = django_filters.CharFilter(lookup_expr="icontains")
    budget_min = django_filters.NumberFilter(field_name="budget", lookup_expr="gte")
    budget_max = django_filters.NumberFilter(field_name="budget", lookup_expr="lte")
    status = django_filters.ChoiceFilter(choices=BuyerRequest.Status.choices)
    urgency = django_filters.ChoiceFilter(choices=BuyerRequest.Urgency.choices)
    date_from = django_filters.DateTimeFilter(field_name="created_at", lookup_expr="gte")
    date_to = django_filters.DateTimeFilter(field_name="created_at", lookup_expr="lte")

    class Meta:
        model = BuyerRequest
        fields = []

    def filter_category(self, queryset, name, value):
        category = Category.objects.filter(pk=value, is_active=True).first()
        if category is None:
            return queryset.none()
        return queryset.filter(category_id__in=get_active_category_descendant_ids(category.pk))

    def filter_category_slug(self, queryset, name, value):
        category = Category.objects.filter(slug=value, is_active=True).first()
        if category is None:
            return queryset.none()
        return queryset.filter(category_id__in=get_active_category_descendant_ids(category.pk))

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        for parameter, value in self.data.items():
            if not parameter.startswith("attribute_"):
                continue
            key = parameter[len("attribute_"):]
            if not key or not CategoryAttribute.objects.filter(key=key, is_active=True).exists():
                raise ValidationError({parameter: "Unknown or inactive category attribute."})
            queryset = queryset.filter(**{
                f"category_attribute_values__{key}": value,
            })
        return queryset
