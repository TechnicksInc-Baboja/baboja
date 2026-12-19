from rest_framework.pagination import PageNumberPagination


class StandardPagination(PageNumberPagination):
    """Page-number pagination that honours an explicit ``?page_size=``.

    Without ``page_size_query_param`` every ``page_size`` sent by the client is
    silently ignored and callers always get ``PAGE_SIZE`` rows (this broke the
    wallet chart, which needs 500). Requests are capped so a client cannot ask
    for an unbounded page.
    """

    page_size_query_param = "page_size"
    max_page_size = 500
