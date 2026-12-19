from django.db import connection
from django.db.models import Q, Value, Case, When, IntegerField


def is_postgres():
    return connection.vendor == "postgresql"


def _get_pg_modules():
    from django.contrib.postgres.search import SearchVector, SearchQuery, SearchRank, TrigramSimilarity
    return SearchVector, SearchQuery, SearchRank, TrigramSimilarity


def _build_search_vector():
    SearchVector, _, _, _ = _get_pg_modules()
    vectors = [
        SearchVector("title", weight="A", config="english"),
        SearchVector("description", weight="B", config="english"),
        SearchVector("location", weight="D", config="english"),
        SearchVector("tags", weight="C", config="english"),
        SearchVector("category__name", weight="B", config="english"),
        SearchVector("buyer__first_name", weight="D", config="english"),
        SearchVector("buyer__last_name", weight="D", config="english"),
    ]
    sv = vectors[0]
    for v in vectors[1:]:
        sv = sv + v
    return sv


def search_buyer_requests(queryset, query, filters=None):
    if not query:
        return queryset.order_by("-created_at")

    if is_postgres():
        try:
            return _search_pg(queryset, query)
        except Exception:
            return _search_fallback(queryset, query)
    return _search_fallback(queryset, query)


def _search_pg(queryset, query):
    SearchVector, SearchQuery, SearchRank, TrigramSimilarity = _get_pg_modules()
    search_vector = _build_search_vector()
    search_query = SearchQuery(query, config="english")
    trigram = TrigramSimilarity("title", query)

    qs = queryset.annotate(
        search=search_vector,
        rank=SearchRank(search_vector, search_query),
        title_similarity=trigram,
    ).filter(search__icontains=query)

    qs = qs.annotate(
        relevance=Case(
            When(title__iexact=query, then=Value(100)),
            When(title__istartswith=query, then=Value(80)),
            When(title__icontains=query, then=Value(50)),
            default=Value(0),
            output_field=IntegerField(),
        )
    )

    return qs.order_by("-relevance", "-rank", "-title_similarity", "-created_at")


def _search_fallback(queryset, query):
    terms = query.strip().split()
    q_objects = Q()

    for term in terms:
        term_q = Q()
        for field in ("title", "description", "location", "tags"):
            term_q |= Q(**{f"{field}__icontains": term})
        for field in ("category__name", "buyer__first_name", "buyer__last_name", "buyer__email"):
            term_q |= Q(**{f"{field}__icontains": term})
        q_objects &= term_q

    qs = queryset.filter(q_objects)

    qs = qs.annotate(
        relevance=Case(
            When(title__iexact=query, then=Value(100)),
            When(title__istartswith=query, then=Value(80)),
            When(title__icontains=query, then=Value(50)),
            When(category__name__icontains=query, then=Value(30)),
            default=Value(10),
            output_field=IntegerField(),
        )
    )

    return qs.order_by("-relevance", "-created_at")


def get_search_suggestions(queryset, query, limit=10):
    if len(query) < 1:
        return queryset.none()

    if is_postgres():
        try:
            _, _, _, TrigramSimilarity = _get_pg_modules()
            trigram = TrigramSimilarity("title", query)
            return (
                queryset.annotate(similarity=trigram)
                .filter(Q(title__icontains=query) | Q(similarity__gt=0.1))
                .order_by("-similarity")[:limit]
            )
        except Exception:
            pass

    return queryset.filter(
        Q(title__icontains=query) | Q(category__name__icontains=query)
    ).order_by("-created_at")[:limit]
