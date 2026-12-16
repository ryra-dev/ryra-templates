A folder is a table, a note is a row and its properties are the columns. Open CRM for the Pipeline, the People by company, the Companies and the deals Gone quiet.

- A company is a note in Companies: its `domain`, and a `status` of Prospect, Customer or Past.
- A person is a note in People: `company`, a link to the company's note, then `email` and `role`.
- A deal is a note in Deals: `company` and `contact` as links, a `stage`, a `value`, and what is `next` and `when`.
- A call or a meeting is a note in Log: `contact` and `company` as links, its `date`, and what was said as its text. Mail and calendar are read for you, so write down only what they cannot know.
- A deal moves when its card is dragged to another column of the Pipeline or its `stage` is changed: Lead, Talking, Proposal, Won or Lost.

A link is written `company: "[[Loomstack]]"`. A person's note ends with the two lines that show their timeline and their deals:

```
![[Timeline.base]]

![[Related.base#Deals]]
```

A company's note ends with three, for its people, its deals and its timeline:

```
![[Related.base#People]]

![[Related.base#Deals]]

![[Timeline.base]]
```

Plain text is what a note holds. A tag with a mark on it, such as when the last mail was, is read from Gmail or Google Calendar as you look and is written nowhere. Gone quiet lists the open deals whose contact has had no mail for 14 days.

Apollo is not read. To see each person's job title there beside their `role`, connect Apollo, add a join named `apollo` of `apollo.contacts` on `email` to CRM, and `apollo.job` to the columns of People.
