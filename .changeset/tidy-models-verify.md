---
"@examslice/webgpu": patch
---

Verify cached model artifacts against the manifest size and SHA-256 before use. A corrupt or truncated cache entry is now evicted and refetched instead of being returned forever, downloads that fail verification are never cached, and requested SHA-256 verification no longer silently passes when `crypto.subtle` is unavailable.
