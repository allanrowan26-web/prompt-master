# Prompt Master

Improves your prompt before you send it. Press **✦ Prompt Master** (just above the prompt box) or type `/prompt-master <your rough prompt>`.
It reads your draft, asks up to 3 quick questions (audience, what great looks like, format) only if they're missing, then rewrites it as
Role / Task / Context / Format / Quality check. Unknowns appear as `[fill this in: ...]`. Choose **Use this**, **Edit** or **Keep mine**.
It never sends anything: you always press send yourself.

## Install (once, works in every session)

At the prompt of a Claude Code session:

```
/plugin install prompt-master --marketplace allanrowan26-web/prompt-master
```

Answer `y` to add the marketplace, then pick the **user** scope so it loads in all your projects. From a shell:

```
claude plugin install prompt-master --marketplace allanrowan26-web/prompt-master
```
