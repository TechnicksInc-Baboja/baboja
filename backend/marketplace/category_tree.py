from .models import Category


def get_visible_active_category_ids():
    rows = list(
        Category.objects.values_list("id", "parent_id", "is_active")
    )
    categories = {
        category_id: (parent_id, is_active)
        for category_id, parent_id, is_active in rows
    }
    visible_ids = set()

    for category_id, (parent_id, is_active) in categories.items():
        if not is_active:
            continue
        current_id = parent_id
        seen = {category_id}
        visible = True
        while current_id is not None:
            if current_id in seen:
                visible = False
                break
            seen.add(current_id)
            parent = categories.get(current_id)
            if parent is None or not parent[1]:
                visible = False
                break
            current_id = parent[0]
        if visible:
            visible_ids.add(category_id)

    return visible_ids


def get_active_category_descendant_ids(category_id):
    rows = Category.objects.values_list("id", "parent_id")
    child_ids = {}
    for child_id, parent_id in rows:
        child_ids.setdefault(parent_id, []).append(child_id)

    result = {category_id}
    frontier = [category_id]
    while frontier:
        for child_id in child_ids.get(frontier.pop(), ()):
            if child_id not in result:
                result.add(child_id)
                frontier.append(child_id)
    return result & get_visible_active_category_ids()
