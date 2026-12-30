# Security Policy

## Privacy-First Architecture

By default (`mode: "local"`), **ExamSlice** executes all layout analysis, OCR, PDF rendering, and question cropping 100% locally inside the user's browser via WebGPU / WebAssembly. Exam images and PDFs never leave the user's device unless the user explicitly enables an external BYOK VLM endpoint or `mode: "pro"`.

All downloaded ONNX artifacts are verified against the SHA-256 checksums declared in `models/manifest.json` before being cached in OPFS.

## Reporting a Vulnerability

If you discover a security issue (for example, model integrity bypass, XSS in Studio, or unsafe credential handling in BYOK/Pro headers), please **do not** open a public issue. Instead, report it privately via GitHub Security Advisories at:

`https://github.com/examslice/examslice/security/advisories/new`

We aim to acknowledge reports within 48 hours and provide a fix or mitigation plan promptly.
