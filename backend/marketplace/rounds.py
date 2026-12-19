from django.db import transaction

from .models import BuyerRequest, Offer

MAX_SELLERS_PER_ROUND = 5
MAX_OFFERS_PER_SELLER = 3


def current_round_offers(buyer_request):
    return buyer_request.offers.filter(marketplace_round=buyer_request.marketplace_round)


def seller_attempt_count(buyer_request, seller):
    return buyer_request.offers.filter(seller=seller).count()


def pending_offer_count(buyer_request):
    return current_round_offers(buyer_request).filter(status=Offer.Status.PENDING).count()


def rejected_seller_count(buyer_request):
    return current_round_offers(buyer_request).filter(
        status=Offer.Status.REJECTED,
    ).values_list("seller_id", flat=True).distinct().count()


def has_accepted_offer(buyer_request):
    return buyer_request.status == BuyerRequest.Status.ACCEPTED or buyer_request.offers.filter(
        status=Offer.Status.ACCEPTED,
    ).exists()


def seller_slots_remaining(buyer_request):
    if buyer_request.status != BuyerRequest.Status.OPEN or has_accepted_offer(buyer_request):
        return 0
    return max(0, MAX_SELLERS_PER_ROUND - pending_offer_count(buyer_request))


def sync_marketplace_state(buyer_request):
    if buyer_request.status not in (BuyerRequest.Status.OPEN, BuyerRequest.Status.ACCEPTED):
        return {"pending_count": 0, "has_accepted_offer": has_accepted_offer(buyer_request)}

    accepted = has_accepted_offer(buyer_request)
    pending_count = pending_offer_count(buyer_request)
    if accepted:
        status = BuyerRequest.Status.ACCEPTED
        is_public = False
        negotiation_status = BuyerRequest.NegotiationStatus.IN_NEGOTIATION
    else:
        status = BuyerRequest.Status.OPEN
        is_public = pending_count < MAX_SELLERS_PER_ROUND
        negotiation_status = (
            BuyerRequest.NegotiationStatus.IN_NEGOTIATION
            if pending_count
            else BuyerRequest.NegotiationStatus.OPEN
        )

    changed_fields = []
    for field, value in (
        ("status", status),
        ("is_public", is_public),
        ("negotiation_status", negotiation_status),
    ):
        if getattr(buyer_request, field) != value:
            setattr(buyer_request, field, value)
            changed_fields.append(field)
    if changed_fields:
        buyer_request.save(update_fields=[*changed_fields, "updated_at"])

    return {"pending_count": pending_count, "has_accepted_offer": accepted}


def maybe_return_to_marketplace(buyer_request):
    if buyer_request.status != BuyerRequest.Status.OPEN or has_accepted_offer(buyer_request):
        return False
    if current_round_offers(buyer_request).filter(status=Offer.Status.PENDING).exists():
        return False

    rejected_sellers = rejected_seller_count(buyer_request)
    if rejected_sellers < MAX_SELLERS_PER_ROUND:
        return False

    buyer_request.marketplace_round += 1
    buyer_request.status = BuyerRequest.Status.OPEN
    buyer_request.is_public = True
    buyer_request.negotiation_status = BuyerRequest.NegotiationStatus.OPEN
    buyer_request.save(update_fields=(
        "marketplace_round", "status", "is_public", "negotiation_status", "updated_at",
    ))

    from apps.matching_engine.models import DemandMatchState
    from apps.matching_engine.selectors import transition_demand_state

    state = DemandMatchState.objects.filter(demand_id=buyer_request.id).first()
    if state and state.status in (
        DemandMatchState.Status.NEGOTIATING,
        DemandMatchState.Status.PAUSED,
    ):
        transition_demand_state(
            buyer_request.id,
            DemandMatchState.Status.MATCHING,
            reason="all_sellers_rejected",
        )
    transaction.on_commit(lambda: _notify_round_reopened(buyer_request.id))
    return True


def update_marketplace_round_state(buyer_request):
    returned = maybe_return_to_marketplace(buyer_request)
    state = sync_marketplace_state(buyer_request)
    maybe_complete_demand(buyer_request)
    return returned, state


def maybe_complete_demand(buyer_request):
    if buyer_request.status != BuyerRequest.Status.ACCEPTED:
        return False
    if current_round_offers(buyer_request).filter(status=Offer.Status.PENDING).exists():
        return False

    from .models import Order, OrderStatus

    accepted_offer_ids = buyer_request.offers.filter(
        status=Offer.Status.ACCEPTED,
    ).values_list("id", flat=True)
    orders = Order.objects.filter(
        buyer_request=buyer_request,
        offer_id__in=accepted_offer_ids,
    )
    if not orders.exists() or orders.exclude(status=OrderStatus.COMPLETED).exists():
        return False

    buyer_request.status = BuyerRequest.Status.COMPLETED
    buyer_request.is_public = False
    buyer_request.negotiation_status = BuyerRequest.NegotiationStatus.CLOSED
    buyer_request.save(update_fields=(
        "status", "is_public", "negotiation_status", "updated_at",
    ))

    from apps.matching_engine.models import DemandMatchState
    from apps.matching_engine.selectors import transition_demand_state

    transition_demand_state(
        buyer_request.id,
        DemandMatchState.Status.COMPLETED,
        reason="all_accepted_orders_completed",
    )
    transaction.on_commit(lambda: _notify_demand_closed(buyer_request.id))
    return True


def _notify_demand_closed(demand_id):
    from apps.matching_engine.signals import _dispatch_demand_event

    _dispatch_demand_event("demand_closed", demand_id)


def _notify_round_reopened(demand_id):
    from apps.matching_engine.signals import _dispatch_demand_event, _dispatch_matching

    _dispatch_demand_event("negotiation_failed", demand_id)
    _dispatch_demand_event("demand_resumed", demand_id)
    _dispatch_matching(demand_id)
