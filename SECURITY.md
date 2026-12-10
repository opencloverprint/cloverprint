# Security

Cloverprint makes evidence, so a flaw that lets someone fake, backdate or break a proof is the most serious kind of bug here.

## Reporting a problem

Please **don't open a public issue** for anything that could help someone forge a proof. Use GitHub's private vulnerability reporting instead: **Security → Report a vulnerability** on this repository.

Ordinary bugs (something crashes, looks wrong, or won't open) are fine as normal issues.

## What we promise

- Only fingerprints (SHA-256 hashes) ever leave your device, and only to the OpenTimestamps calendar servers. For a project snapshot that is one fingerprint, of the file list. The list itself, with its file names, stays in your `cloverprint/` folder and goes only where you put that folder.
- No analytics, no trackers, no third-party scripts or CDNs.
- Every proof can be checked with the official OpenTimestamps tools, without Cloverprint.

If you find the app breaking one of these promises, that's a security bug. Please report it.
