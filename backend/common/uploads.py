"""Upload paths that keep media grouped under the record that owns it.

Every uploaded file is stored in a sub-directory named after its parent row, so
all files belonging to one user, request, offer, dispute or conversation live
together and can be found or cleaned up as a unit::

    avatars/user_74/avatar_ab12cd.png
    buyer_requests/98/photo_ab12cd.jpg
    offer_attachments/12/quote_ab12cd.pdf
    dispute_evidence/3/receipt_ab12cd.jpg
    message_attachments/45/img_ab12cd.jpg

The ``unassigned`` fallback is only used when a file is attached before the
parent row has a primary key (fixtures, some admin flows). ``manage.py
organize_media`` moves those files into place once the row exists.
"""

import os


def _filename(filename):
    """Return only the file name, never a caller-supplied directory."""
    return os.path.basename(str(filename).replace("\\", "/"))


def _subdir(value):
    return str(value) if value else "unassigned"


def avatar_upload_to(instance, filename):
    """``avatars/user_<id>/<file>`` for ``User.avatar``."""
    owner = f"user_{instance.pk}" if instance.pk else "user_unassigned"
    return f"avatars/{owner}/{_filename(filename)}"


def buyer_request_image_upload_to(instance, filename):
    """``buyer_requests/<request id>/<file>`` for ``BuyerRequestImage.image``."""
    return f"buyer_requests/{_subdir(instance.buyer_request_id)}/{_filename(filename)}"


def story_media_upload_to(instance, filename):
    """``stories/<story id>/<file>`` for ``StoryMedia.file``."""
    return f"stories/{_subdir(instance.story_id)}/{_filename(filename)}"


def reel_video_upload_to(instance, filename):
    """``reels/<reel id>/<file>`` for ``Reel.video``."""
    return f"reels/{_subdir(instance.pk)}/{_filename(filename)}"


def reel_thumbnail_upload_to(instance, filename):
    """``reels/<reel id>/poster_<file>`` for ``Reel.thumbnail``."""
    return f"reels/{_subdir(instance.pk)}/poster_{_filename(filename)}"


def offer_attachment_upload_to(instance, filename):
    """``offer_attachments/<offer id>/<file>`` for ``OfferAttachment.file``."""
    return f"offer_attachments/{_subdir(instance.offer_id)}/{_filename(filename)}"


def dispute_evidence_upload_to(instance, filename):
    """``dispute_evidence/<dispute id>/<file>`` for ``DisputeEvidence.file``."""
    return f"dispute_evidence/{_subdir(instance.dispute_id)}/{_filename(filename)}"


def message_attachment_upload_to(instance, filename):
    """``message_attachments/<conversation id>/<file>`` for ``Message.attachment``.

    The public media guard blocks everything under ``message_attachments/``, so
    nesting these files deeper keeps them private too.
    """
    return f"message_attachments/{_subdir(instance.conversation_id)}/{_filename(filename)}"
