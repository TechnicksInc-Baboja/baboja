"""Phase 10 (I): every administrative matching action is audited.

`log_admin_action` records the administrator identity, the action, the
affected target, the reason and a timestamp. Never raises: an audit
failure must not roll back the administrator's operation (operations
are validated independently).
"""


def log_admin_action(user, action, target_type="", target_id="", reason="",
                     metadata=None):
    from ..models import AdminActionLog
    try:
        return AdminActionLog.objects.create(
            admin=user if (user and getattr(user, "is_authenticated", False))
            else None,
            action=action,
            target_type=target_type or "",
            target_id=str(target_id) if target_id is not None else "",
            reason=reason or "(not provided)",
            metadata=metadata or {},
        )
    except Exception:
        import logging
        logging.getLogger(__name__).exception(
            "Failed to record admin action %s", action)
        return None
