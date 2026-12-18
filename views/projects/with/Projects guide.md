A folder is a table, a note is a row and its properties are the columns. Open Projects for the projects with their open tasks counted, the Board of the open tasks, and the same tasks By project.

- A project is a note in Projects: a `status` of Planned, Active or Done, its `owner` and its `deadline`.
- A task is a note in Tasks: `project`, a link to the project's note, a `status` of Todo, Doing or Done, its `assignee`, and `scheduled`, the day it is worked on.
- A task moves when its card is dragged to another column of the Board or its `status` is changed. Dragged to Done it leaves the Board, and its project counts it as done.

A link is written `project: "[[Website relaunch]]"`. A new project starts with the line that lists its tasks in its own note:

```
![[Project tasks.base]]
```

Projects counts what is in Tasks: Open tasks is how many of a project's tasks are not Done, Next is the one scheduled first, and Done is how many are, with both counts summed under the table. Nothing is written to the project for it. By project says under its rows how many tasks name no project, with a button that shows them.

No integration is read. To count each project's Linear issues beside its tasks, connect Linear, add a join named `linear` of `linear.issues` with your team on `file.name` to Projects, and `linear.count` to the columns of Projects: an issue is matched by the name of its project in Linear.
