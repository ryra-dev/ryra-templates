---
email: grace@harbor.example
stage: Customer
next: Ask how the rollout went
when: {{today+9}}
---

```base
filters: file.hasLink(this.file.path)
sources:
  mail:
    from:
      gmail.messages:
        search: "{from:${this.email} to:${this.email}}"
    date: received
  meetings:
    from:
      google-calendar.events: {}
    find: ${this.email}
    date: start
  notes:
    date: created
views:
  - type: list
    name: Timeline
```
