"""Generate compact display images at publish time without modifying Notion originals."""
from io import BytesIO
from pathlib import Path
import hashlib
import warnings
from PIL import Image, ImageOps

# Covers display at most ~380 CSS px wide (popup column) and ~260px on
# the hero stage, so an 800px edge still covers 2x retina there while
# roughly halving the bytes of the previous 1200px/q88 output.
MAX_EDGE = 800
QUALITY = 82


def optimize_cover(root, destination, relative):
    path = Path(relative)
    if path.is_absolute() or ".." in path.parts or not path.as_posix().startswith("assets/covers/"):
        raise ValueError("Invalid local artwork path")
    original = (root / path).read_bytes()
    digest = hashlib.sha256(original + b"memories-800-q82-v2").hexdigest()[:12]
    stem = f"assets/covers/{path.stem}-{digest}"
    data, extension = original, path.suffix
    width = height = None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(original)) as image:
                width, height = ImageOps.exif_transpose(image).size
                # Animated artwork keeps every original frame and its timing.
                if not getattr(image, "is_animated", False):
                    icc = image.info.get("icc_profile")
                    image = ImageOps.exif_transpose(image)
                    image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
                    width, height = image.size
                    image = image.convert("RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB")
                    output = BytesIO()
                    options = {"icc_profile": icc} if icc else {}
                    image.save(output, "WEBP", quality=QUALITY, method=6, **options)
                    if output.tell() < len(original):
                        data, extension = output.getvalue(), ".webp"
    except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        # Existing browser-supported artwork remains available if conversion is unsupported.
        pass
    result = stem + extension
    out = destination / result
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    # Final pixel dimensions let the page reserve each cover's exact
    # display box before it loads (no scroll-time size changes).
    return result, len(original), len(data), width, height
