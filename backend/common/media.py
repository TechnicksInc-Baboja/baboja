"""Cheap media inspection for user uploads.

Extensions and browser-provided content types are attacker-controlled, so the
first bytes of a file are checked against the container signature. Duration is
read from the file itself when the format allows it; an unreadable header is
reported as ``None`` so callers can decide whether to fall back or reject.
"""

import struct

EBML_MAGIC = b"\x1aE\xdf\xa3"
ISO_BMFF_TYPES = {b"isom", b"iso2", b"mp41", b"mp42", b"avc1", b"M4V ", b"qt  "}


def _head(upload, size=16):
    upload.seek(0)
    data = upload.read(size)
    upload.seek(0)
    return data


def image_signature_matches(upload):
    head = _head(upload, 16)
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return True
    if head.startswith(b"\xff\xd8\xff"):
        return True
    if head.startswith(b"GIF87a") or head.startswith(b"GIF89a"):
        return True
    return head[:4] == b"RIFF" and head[8:12] == b"WEBP"


def video_signature_matches(upload):
    head = _head(upload, 16)
    if head.startswith(EBML_MAGIC):
        return True
    return len(head) >= 12 and head[4:8] == b"ftyp"


def video_duration_ms(upload):
    """Best-effort duration in milliseconds, or ``None`` when unreadable."""
    try:
        if _head(upload, 4).startswith(EBML_MAGIC):
            duration = _webm_duration_ms(upload)
        else:
            duration = _iso_duration_ms(upload)
    except (OSError, struct.error, ValueError):
        return None
    if duration is None or not 1_000 <= duration <= 24 * 60 * 60 * 1000:
        return None
    return int(duration)


def _u32(data, offset):
    return struct.unpack_from(">I", data, offset)[0]


def _iter_boxes(upload, start, end):
    """Yield (type, content start, box end) for ISO BMFF boxes in a range."""
    position = start
    for _ in range(10_000):
        if position + 8 > end:
            return
        upload.seek(position)
        head = upload.read(8)
        if len(head) < 8:
            return
        size = _u32(head, 0)
        kind = head[4:8]
        header = 8
        if size == 1:
            large = upload.read(8)
            if len(large) < 8:
                return
            size = struct.unpack(">Q", large)[0]
            header = 16
        elif size == 0:
            size = end - position
        if size < header or position + size > end:
            return
        yield kind, position + header, position + size
        position += size


def _iso_duration_ms(upload):
    upload.seek(0, 2)
    total = upload.tell()
    upload.seek(0)
    for kind, start, end in _iter_boxes(upload, 0, total):
        if kind != b"moov":
            continue
        for child, child_start, child_end in _iter_boxes(upload, start, end):
            if child != b"mvhd":
                continue
            upload.seek(child_start)
            data = upload.read(min(32, child_end - child_start))
            if len(data) < 20:
                return None
            version = data[0]
            if version == 1:
                if len(data) < 32:
                    return None
                timescale = _u32(data, 20)
                duration = struct.unpack_from(">Q", data, 24)[0]
                unknown = 0xFFFFFFFFFFFFFFFF
            else:
                timescale = _u32(data, 12)
                duration = _u32(data, 16)
                unknown = 0xFFFFFFFF
            if timescale <= 0 or duration <= 0 or duration == unknown:
                return None
            return duration * 1000 / timescale
    return None


def _read_vint(buffer, keep_marker, max_length):
    if not buffer:
        return None, 0
    first = buffer[0]
    if first == 0:
        return None, 0
    mask = 0x80
    length = 1
    while length <= max_length and not first & mask:
        mask >>= 1
        length += 1
    if length > max_length or len(buffer) < length:
        return None, 0
    if keep_marker:
        return int.from_bytes(buffer[:length], "big"), length
    value = first & (mask - 1)
    for index in range(1, length):
        value = (value << 8) | buffer[index]
    if value == (1 << (7 * length)) - 1:
        return None, length
    return value, length


def _ebml_element(upload, position, limit):
    upload.seek(position)
    head = upload.read(12)
    if not head:
        return None
    element_id, id_length = _read_vint(head, True, 4)
    if element_id is None:
        return None
    size, size_length = _read_vint(head[id_length:], False, 8)
    header = id_length + size_length
    if not size_length or position + header > limit:
        return None
    content = position + header
    if size is None:
        end = limit
    else:
        end = content + size
        if end > limit:
            return None
    return element_id, content, end


def _webm_segment_duration(upload, start, end):
    position = start
    for _ in range(10_000):
        element = _ebml_element(upload, position, end)
        if element is None:
            return None
        element_id, content, element_end = element
        if element_id == 0x1549A966:
            return _webm_info_duration(upload, content, element_end)
        position = element_end
    return None


def _webm_info_duration(upload, start, end):
    scale = 1_000_000
    duration = None
    position = start
    for _ in range(1_000):
        element = _ebml_element(upload, position, end)
        if element is None:
            break
        element_id, content, element_end = element
        length = element_end - content
        if element_id == 0x2AD7B1 and 1 <= length <= 8:
            upload.seek(content)
            scale = int.from_bytes(upload.read(length), "big")
        elif element_id == 0x4489 and length in (4, 8):
            upload.seek(content)
            raw = upload.read(length)
            duration = struct.unpack(">f" if length == 4 else ">d", raw)[0]
        position = element_end
    if duration is None or scale <= 0:
        return None
    return duration * scale / 1_000_000


def _webm_duration_ms(upload):
    upload.seek(0, 2)
    total = upload.tell()
    upload.seek(0)
    position = 0
    for _ in range(100):
        element = _ebml_element(upload, position, total)
        if element is None:
            return None
        element_id, content, element_end = element
        if element_id == 0x18538067:
            return _webm_segment_duration(upload, content, element_end)
        position = element_end
    return None
