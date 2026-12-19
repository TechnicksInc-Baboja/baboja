from celery import shared_task


@shared_task(name="accounts.tasks.restore_expired_nonpayment_suspensions_task")
def restore_expired_nonpayment_suspensions_task():
    from marketplace.nonpayment import restore_expired_nonpayment_suspensions

    restored = restore_expired_nonpayment_suspensions()
    return {"restored": restored}
