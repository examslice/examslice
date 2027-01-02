---
"@examslice/webgpu": patch
---

Keep OCR tensor dimensions within the requested `maxSide`/`maxWidth` when those maxima are not multiples of the model's 32/8 alignment, instead of rounding or padding past them.

