def get_effective_category_attributes(category):
    """Return active category attributes, including opted-in ancestor fields."""
    attributes_by_key = {}
    seen_category_ids = set()
    current = category

    while current is not None and current.pk not in seen_category_ids:
        seen_category_ids.add(current.pk)
        attributes = current.attributes.all()
        if current.pk != category.pk:
            attributes = [attribute for attribute in attributes if attribute.inherit_to_children]
        for attribute in attributes:
            if attribute.is_active:
                attributes_by_key.setdefault(attribute.key, attribute)
        current = current.parent

    return sorted(
        attributes_by_key.values(),
        key=lambda attribute: (attribute.display_order, attribute.name.lower()),
    )
