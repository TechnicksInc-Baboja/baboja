import json
import logging
import math
import re
from collections import Counter

from django.conf import settings

logger = logging.getLogger(__name__)

try:
    import requests
except ImportError:
    requests = None

DEEPSEEK_API_URL = "https://api.deepseek.com/v1/chat/completions"

TFIDF_CORPUS = [
    "Need a professional web developer for an e-commerce platform",
    "Looking for a graphic designer to create brand assets",
    "Need a plumber to fix bathroom fixtures",
    "Looking for a math tutor for high school student",
    "Need wedding photography for outdoor ceremony",
    "Looking for an electrician to install lighting",
    "Need a content writer for blog posts about technology",
    "Looking for a carpenter to build custom furniture",
    "Need mobile app developer for iOS and Android",
    "Looking for a personal fitness trainer",
    "Need a digital marketing specialist for SEO",
    "Looking for someone to assemble IKEA furniture",
    "Need a mechanic to repair car engine",
    "Looking for a house cleaning service weekly",
    "Need a professional accountant for tax filing",
    "Looking for a chef for private dinner party",
    "Need a translator for English to French documents",
    "Looking for a yoga instructor for group classes",
    "Need a video editor for YouTube content",
    "Looking for a landscape designer for backyard",
]

# Prompt-injection patterns to strip from user-supplied text
INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+)?(previous|above)\s+instructions|"
    r"you\s+are\s+(now|no\s+longer)|"
    r"system\s*:|"
    r"forget\s+(all\s+)?(previous|above)|"
    r"new\s+instructions\s*:|"
    r"override\s+your\s+(directives|instructions|prompt))",
    re.IGNORECASE,
)

ALLOWED_OUTPUT_KEYS = {"score", "reasoning", "suggested_actions", "seller_id", "rank", "ai_score"}


def _sanitize_text(text, max_length=1000):
    """Strip HTML, truncate, and remove prompt-injection patterns."""
    if not isinstance(text, str):
        text = str(text) if text is not None else ""
    text = re.sub(r"<[^>]*>", "", text)
    text = INJECTION_PATTERNS.sub("[redacted]", text)
    text = text.strip()[:max_length]
    return text


def _sanitize_output(obj):
    """Validate and sanitize AI output dict."""
    if not isinstance(obj, dict):
        return {"score": 50.0, "reasoning": "Invalid response format", "suggested_actions": []}

    result = {}
    for key in obj:
        if key in ALLOWED_OUTPUT_KEYS:
            result[key] = obj[key]

    # Validate score
    score = result.get("score", 50)
    try:
        score = float(score)
    except (TypeError, ValueError):
        score = 50.0
    result["score"] = max(0.0, min(100.0, score))

    # Sanitize reasoning
    reasoning = result.get("reasoning", "")
    if isinstance(reasoning, str):
        reasoning = re.sub(r"<[^>]*>", "", reasoning)
        result["reasoning"] = reasoning.strip()[:1000]
    else:
        result["reasoning"] = str(reasoning)[:1000] if reasoning else ""

    # Validate suggested_actions
    actions = result.get("suggested_actions", [])
    if not isinstance(actions, list):
        actions = []
    result["suggested_actions"] = [
        re.sub(r"<[^>]*>", "", str(a))[:500] for a in actions if isinstance(a, (str, int, float))
    ][:10]

    return result


def _sanitize_rank_output(rankings, original_sellers):
    """Sanitize AI rank output list."""
    if not isinstance(rankings, list):
        return original_sellers
    seller_map = {s.get("id"): s for s in original_sellers}
    result = []
    for r in rankings:
        if not isinstance(r, dict):
            continue
        sid = r.get("seller_id")
        if sid in seller_map:
            entry = dict(seller_map[sid])
            ai_score = r.get("ai_score", 50)
            try:
                ai_score = max(0.0, min(100.0, float(ai_score)))
            except (TypeError, ValueError):
                ai_score = 50.0
            entry["ai_score"] = ai_score
            reasoning = r.get("reasoning", "")
            if isinstance(reasoning, str):
                reasoning = re.sub(r"<[^>]*>", "", reasoning)[:1000]
            entry["ai_reasoning"] = reasoning
            result.append(entry)
    return result if result else original_sellers


def _record_embedding_error(backend, context, ref_id, message):
    """Best-effort persistence of embedding failures (Phase 10 E).

    The admin AI view surfaces these rows; recording must never break
    matching, so any storage problem is swallowed after logging.
    Secrets are never stored.
    """
    try:
        from ..models import AiEmbeddingError
        AiEmbeddingError.objects.create(
            backend=backend[:60],
            context=context if context in ("demand", "seller", "other") else "other",
            ref_id=ref_id,
            message=str(message)[:2000],
        )
    except Exception as e:  # pragma: no cover - defensive
        logger.warning(f"Could not record embedding error: {e}")


class AIClient:
    """AI client for seller-buyer matching with hybrid embedding support.

    Embedding priority:
      1. sentence-transformers (local, semantic, 384-dim)
      2. TF-IDF vectorizer (sklearn, keyword-based, 256-dim)
      3. Simple token-frequency vector (zero-dependency fallback)
    """

    def __init__(self, api_key=None, model="deepseek-chat", config=None):
        self.api_key = api_key or getattr(settings, "DEEPSEEK_API_KEY", None)
        self.model = model
        self._encoder = None
        self._tfidf_vectorizer = None
        self._tfidf_matrix = None
        self.config = config or {}

    # ── Existing DeepSeek Chat API ────────────────────────────────────

    @staticmethod
    def backend_info(config):
        """Non-secret embedding backend info for the admin AI view.

        Reports which backend would currently serve ``embed_text`` and
        whether each dependency is importable. No API key material is
        ever included.
        """
        deps = {"sentence_transformers": False, "sklearn": False}
        try:
            import sentence_transformers  # noqa: F401
            deps["sentence_transformers"] = True
        except Exception:
            pass
        try:
            import sklearn  # noqa: F401
            deps["sklearn"] = True
        except Exception:
            pass
        if deps["sentence_transformers"]:
            active = "sentence-transformers"
        elif deps["sklearn"]:
            active = "tfidf"
        else:
            active = "token-fallback"
        return {
            "embedding_model": config.get("embedding_model", "all-MiniLM-L6-v2"),
            "configured_model": config.get("embedding_model", "all-MiniLM-L6-v2"),
            "model_version": config.get("embedding_model", "all-MiniLM-L6-v2"),
            "active_backend": active,
            "dependencies": deps,
            "semantic_matching_enabled": bool(
                config.get("semantic_matching_enabled", True)),
        }

    def is_available(self):
        return bool(self.api_key) and requests is not None

    def score_match(self, buyer_request_data, seller_data):
        """AI scoring: how well a seller matches a buyer request."""
        if not self.is_available():
            return {"score": 50.0, "reasoning": "AI unavailable", "suggested_actions": []}

        prompt = self._build_match_prompt(buyer_request_data, seller_data)
        try:
            response = requests.post(
                DEEPSEEK_API_URL,
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self.model,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.3,
                    "max_tokens": 500,
                },
                timeout=15,
            )
            response.raise_for_status()
            result = response.json()
            content = result["choices"][0]["message"]["content"]
            parsed = self._parse_response(content)
            return _sanitize_output(parsed)
        except Exception as e:
            logger.error(f"AI match scoring failed: {e}")
            return {"score": 50.0, "reasoning": f"AI error: {e}", "suggested_actions": []}

    def rank_sellers(self, buyer_request_data, sellers_data):
        """AI ranking of multiple sellers for a buyer request."""
        if not self.is_available():
            return sellers_data

        prompt = self._build_rank_prompt(buyer_request_data, sellers_data)
        try:
            response = requests.post(
                DEEPSEEK_API_URL,
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self.model,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.2,
                    "max_tokens": 1000,
                },
                timeout=20,
            )
            response.raise_for_status()
            result = response.json()
            content = result["choices"][0]["message"]["content"]
            rankings = self._parse_rank_response(content, sellers_data)
            return _sanitize_rank_output(rankings, sellers_data)
        except Exception as e:
            logger.error(f"AI ranking failed: {e}")
            return sellers_data

    # ── Embedding API ─────────────────────────────────────────────────

    def embed_text(self, text):
        """Convert text to embedding vector.

        Priority: sentence-transformers → TF-IDF → token-frequency.
        """
        text = _sanitize_text(text, max_length=2000)
        if not text or not text.strip():
            return self._zero_vector(384)

        vec = self._sentence_transformer_embed(text)
        if vec is not None:
            return vec

        vec = self._tfidf_embed(text)
        if vec is not None:
            return vec

        return self._simple_token_vector(text, 384)

    def embed_demand(self, demand_data):
        """Convert demand dict to embedding vector."""
        text = self._build_demand_text(demand_data)
        return self.embed_text(text)

    def embed_seller(self, seller_data):
        """Convert seller dict to embedding vector."""
        text = self._build_seller_text(seller_data)
        return self.embed_text(text)

    def embed_sellers(self, sellers):
        """Embed a seller batch together to amortize encoder overhead."""
        return self.embed_texts([
            self._build_seller_text(seller) for seller in sellers
        ])

    def embed_texts(self, texts):
        """Embed multiple texts with one model/vectorizer call when available."""
        sanitized = [
            _sanitize_text(text, max_length=2000)
            for text in texts
        ]
        if not sanitized:
            return []

        encoder = self._get_sentence_encoder()
        if encoder is not None:
            try:
                vectors = encoder.encode(
                    sanitized,
                    batch_size=32,
                    show_progress_bar=False,
                )
                return [
                    vector.tolist() if hasattr(vector, "tolist") else list(vector)
                    for vector in vectors
                ]
            except Exception as exc:
                logger.warning("sentence-transformers batch encode failed: %s", exc)
                _record_embedding_error(
                    "sentence-transformers", "other", None, exc
                )

        vectorizer = self._get_tfidf_vectorizer()
        if vectorizer is not None:
            try:
                matrix = vectorizer.transform(sanitized).toarray()
                return [vector.tolist() for vector in matrix]
            except Exception as exc:
                logger.warning("TF-IDF batch embedding failed: %s", exc)
                _record_embedding_error("tfidf", "other", None, exc)

        return [
            self._zero_vector(384) if not text.strip()
            else self._simple_token_vector(text, 384)
            for text in sanitized
        ]

    def compute_similarity(self, vec1, vec2):
        """Cosine similarity between two vectors. Returns 0.0–1.0."""
        return self._cosine_similarity(vec1, vec2)

    def compute_match_similarity(self, demand_data, seller_data, demand_vec=None):
        """Embed seller and compare it with a supplied or freshly embedded demand."""
        if not self.config.get("semantic_matching_enabled", True):
            return 0.0
        if demand_vec is None:
            demand_vec = self.embed_demand(demand_data)
        seller_vec = self.embed_seller(seller_data)
        return self._cosine_similarity(demand_vec, seller_vec)

    # ── Internal: Embedding backends ──────────────────────────────────

    def _sentence_transformer_embed(self, text):
        """Try sentence-transformers. Returns None if unavailable."""
        encoder = self._get_sentence_encoder()
        if encoder is None:
            return None
        try:
            return encoder.encode(text).tolist()
        except Exception as e:
            logger.warning(f"sentence-transformers encode failed: {e}")
            _record_embedding_error(
                "sentence-transformers", "other", None, e)
            return None

    def _get_sentence_encoder(self):
        """Lazy-load and cache the sentence-transformers model."""
        if self._encoder is not None:
            return self._encoder
        model_name = self.config.get("embedding_model", "all-MiniLM-L6-v2")
        try:
            from sentence_transformers import SentenceTransformer
            self._encoder = SentenceTransformer(
                model_name,
                device="cpu",
                model_kwargs={"local_files_only": False},
            )
            logger.info(f"Loaded sentence-transformers model: {model_name}")
            return self._encoder
        except ImportError:
            logger.info("sentence-transformers not installed")
            return None
        except Exception as e:
            logger.warning(f"Failed to load sentence-transformers: {e}")
            _record_embedding_error(
                "sentence-transformers", "other", None, e)
            return None

    def _tfidf_embed(self, text):
        """Try TF-IDF vectorizer. Returns None if sklearn unavailable."""
        vectorizer = self._get_tfidf_vectorizer()
        if vectorizer is None:
            return None
        try:
            return vectorizer.transform([text]).toarray()[0].tolist()
        except Exception as e:
            logger.warning(f"TF-IDF embed failed: {e}")
            _record_embedding_error("tfidf", "other", None, e)
            return None

    def _get_tfidf_vectorizer(self):
        """Lazy-build and cache the TF-IDF vectorizer fitted on corpus."""
        if self._tfidf_vectorizer is not None:
            return self._tfidf_vectorizer
        try:
            from sklearn.feature_extraction.text import TfidfVectorizer
            self._tfidf_vectorizer = TfidfVectorizer(
                max_features=256,
                stop_words="english",
                lowercase=True,
                norm="l2",
            )
            self._tfidf_vectorizer.fit(TFIDF_CORPUS)
            logger.info("Built TF-IDF vectorizer (256 dims)")
            return self._tfidf_vectorizer
        except ImportError:
            logger.info("sklearn not installed")
            return None
        except Exception as e:
            logger.warning(f"Failed to build TF-IDF vectorizer: {e}")
            return None

    # ── Internal: Text builders (sanitized) ──────────────────────────

    def _build_demand_text(self, data):
        """Concatenate demand fields into searchable text (sanitized)."""
        parts = [
            _sanitize_text(data.get("title", ""), 500),
            _sanitize_text(data.get("description", ""), 500),
            _sanitize_text(data.get("category", ""), 200),
        ]
        # ── Structured requirements (Phase 3, additive) ─────────────
        # Every part below is conditioned on a non-empty value, so for
        # legacy demands (structured fields blank) the produced text is
        # byte-identical to the pre-Phase-3 engine.
        subcategory = _sanitize_text(data.get("subcategory", "") or "", 100)
        if subcategory:
            parts.append(subcategory)
        specs = _sanitize_text(data.get("product_specifications", "") or "", 600)
        if specs:
            parts.append(specs)
        category_attributes = data.get("category_attribute_values") or {}
        if category_attributes:
            attributes_text = _sanitize_text(str(category_attributes), 500)
            if attributes_text:
                parts.append(f"category requirements: {attributes_text}")
        brands = _sanitize_text(data.get("brand_preferences", "") or "", 300)
        if brands:
            parts.append(brands)
        customisation = _sanitize_text(data.get("customisation_requirements", "") or "", 600)
        if customisation:
            parts.append(customisation)
        quantity = data.get("quantity")
        unit = _sanitize_text(data.get("unit_of_measurement", "") or "", 30)
        unit_present = bool(unit)
        try:
            qty_relevant = unit_present or int(quantity or 0) > 1
        except (TypeError, ValueError):
            qty_relevant = unit_present
        if qty_relevant:
            quantity_part = _sanitize_text(f"quantity: {quantity} {unit}".strip(), 100)
            if quantity_part:
                parts.append(quantity_part)
        destination = _sanitize_text(data.get("delivery_destination", "") or "", 200)
        if destination:
            parts.append(destination)
        if data.get("allows_partial_fulfilment") is True:
            parts.append("partial fulfilment allowed")
        tags = data.get("tags", [])
        if isinstance(tags, list):
            parts.extend(_sanitize_text(t, 200) for t in tags)
        elif isinstance(tags, str):
            parts.append(_sanitize_text(tags, 200))
        location = _sanitize_text(data.get("location", ""), 200)
        if location:
            parts.append(location)
        urgency = data.get("urgency", "")
        if urgency:
            parts.append(urgency)
        return " ".join(str(p) for p in parts if p)

    def _build_seller_text(self, data):
        """Concatenate seller fields into searchable text (sanitized)."""
        parts = []
        categories = data.get("categories", [])
        if isinstance(categories, list):
            parts.extend(str(c) for c in categories if c)
        elif isinstance(categories, str):
            parts.append(categories)
        name = _sanitize_text(data.get("name", ""), 200)
        if name:
            parts.append(name)
        if data.get("completed_orders", 0) > 0:
            parts.append(f"completed {data['completed_orders']} orders")
        trust = data.get("trust_score", 0)
        if trust:
            parts.append(f"trust score {trust}")
        return " ".join(str(p) for p in parts if p)

    # ── Internal: Pure vector ops ─────────────────────────────────────

    @staticmethod
    def _cosine_similarity(a, b):
        """Pure Python cosine similarity. No numpy dependency."""
        if not a or not b:
            return 0.0
        dot = sum(av * bv for av, bv in zip(a, b))
        norm_a = math.sqrt(sum(av * av for av in a))
        norm_b = math.sqrt(sum(bv * bv for bv in b))
        if norm_a == 0 or norm_b == 0:
            return 0.0
        return max(0.0, min(1.0, dot / (norm_a * norm_b)))

    @staticmethod
    def _zero_vector(dim):
        return [0.0] * dim

    @staticmethod
    def _simple_token_vector(text, dim=384):
        """Zero-dependency fallback: token-frequency vector."""
        tokens = re.findall(r"\w+", text.lower())
        if not tokens:
            return [0.0] * dim
        freq = Counter(tokens)
        total = sum(freq.values())
        vec = [0.0] * dim
        for i, (token, count) in enumerate(freq.most_common(dim)):
            vec[i] = count / total
        return vec

    # ── Prompt builders with boundaries and sanitization ─────────────

    def _build_match_prompt(self, demand, seller):
        title = _sanitize_text(demand.get("title", ""), 500)
        description = _sanitize_text(demand.get("description", ""), 500)
        category = _sanitize_text(demand.get("category", ""), 200)
        budget = demand.get("budget", "")
        location = _sanitize_text(demand.get("location", ""), 200)
        urgency = demand.get("urgency", "")
        tags_raw = demand.get("tags", "")
        tags_str = _sanitize_text(str(tags_raw), 500) if tags_raw else ""

        return f"""You are a marketplace matching AI. Score how well this seller matches the buyer's request.

--- BEGIN INPUT ---

Buyer Request:
- Title: {title}
- Category: {category}
- Description: {description}
- Category-specific requirements: {_sanitize_text(str(demand.get('category_attribute_values') or {}), 500)}
- Budget: {budget}
- Location: {location}
- Urgency: {urgency}
- Tags: {tags_str}

--- END OF INPUT ---

Seller Profile:
- Completed Orders: {seller.get('completed_orders', 0)}
- On-Time Delivery Rate: {seller.get('on_time_delivery_rate', 'N/A')}
- Average Response Time (hours): {seller.get('avg_response_time_hours', 'N/A')}
- Dispute Rate: {seller.get('dispute_rate', 'N/A')}
- Categories: {seller.get('categories', [])}
- Trust Score: {seller.get('trust_score', 'N/A')}

Return a JSON object with:
- "score": number 0-100 (how well this seller fits)
- "reasoning": short explanation
- "suggested_actions": list of strings
Only return valid JSON, no markdown."""

    def _parse_response(self, content):
        try:
            content = content.strip()
            if content.startswith("```"):
                content = content.split("\n", 1)[1].rsplit("\n", 1)[0]
                if content.endswith("```"):
                    content = content[:-3]
            return json.loads(content)
        except (json.JSONDecodeError, KeyError, IndexError) as e:
            return {"score": 50.0, "reasoning": "Parse error", "suggested_actions": []}

    def _build_rank_prompt(self, demand, sellers):
        title = _sanitize_text(demand.get("title", ""), 500)
        description = _sanitize_text(demand.get("description", ""), 500)
        category = _sanitize_text(demand.get("category", ""), 200)
        budget = demand.get("budget", "")
        location = _sanitize_text(demand.get("location", ""), 200)

        sellers_json = json.dumps([
            {"id": s.get("id"), "name": _sanitize_text(s.get("name", ""), 200),
             "completed_orders": s.get("completed_orders"),
             "trust_score": s.get("trust_score"),
             "categories": s.get("categories")}
            for s in sellers
        ], indent=2)
        return f"""You are a marketplace matching AI. Rank these sellers by relevance to the buyer request.

--- BEGIN INPUT ---

Buyer Request:
- Title: {title}
- Category: {category}
- Description: {description}
- Budget: {budget}
- Location: {location}

--- END OF INPUT ---

Sellers:
{sellers_json}

Return a JSON array of objects with:
- "seller_id": the seller's id
- "rank": position 1-based
- "ai_score": number 0-100
- "reasoning": short explanation
Only return valid JSON, no markdown."""

    def _parse_rank_response(self, content, sellers):
        try:
            content = content.strip()
            if content.startswith("```"):
                content = content.split("\n", 1)[1].rsplit("\n", 1)[0]
                if content.endswith("```"):
                    content = content[:-3]
            rankings = json.loads(content)
            seller_map = {s.get("id"): s for s in sellers}
            result = []
            for r in rankings:
                sid = r.get("seller_id")
                if sid in seller_map:
                    seller_map[sid]["ai_score"] = r.get("ai_score", 50)
                    seller_map[sid]["ai_reasoning"] = r.get("reasoning", "")
                    result.append(seller_map[sid])
            return result
        except (json.JSONDecodeError, KeyError, IndexError) as e:
            return sellers
