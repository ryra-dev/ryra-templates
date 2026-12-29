---
when: "[[CRM mail.base#From people]]"
makes: People/{{formula.person}}
once: email
company: "[[{{domain}}]]"
email: "{{address}}"
domain: "{{domain}}"
role: '{{"Their job title, where the mail says it"}}'
about: '{{"Who they are and what they want, in one sentence"}}'
---
Wrote first in [{{title}}]({{link}}).

{{text}}
