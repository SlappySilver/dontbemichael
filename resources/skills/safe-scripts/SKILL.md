---
name: safe-scripts
description: Write and run scripts that change files without losing anything. Use for any script that renames, moves, converts or deletes.
---

1. The script takes a `--dry-run` that only prints what it would do. Run that first and read it.
2. Work on a copy, or copy the originals to a `backup` folder first.
3. Write a log line for every change.
4. Run for real only after the dry run looked right; check a few results.
5. Hand over: the script, the command, the dry-run result and how to undo it.
Never delete or overwrite the only copy.
