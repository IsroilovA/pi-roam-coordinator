## [Unreleased]

### Added

- The coordinator can give a thread a git worktree and a branch of its own, from a base it names, to change code in
  parallel with others.
- **Coordinator**, a setting for all of Pi, a project or a coordinator: how many threads work at once, and the folder
  worktrees go in.
- The coordinator's instructions, in **Context**: its own to open and edit beside the chat, and those from the project and
  Global that apply here too.
- Ask in the chat for a change of how all work is done: the coordinator proposes it, and it is written when an Editor
  approves it on its card.
- The line between the chat and the threads can be dragged; how wide you left them is kept on each device.
- The sidebar says how many threads of a coordinator wait for you, or that something works there.
- **Open in full** for a thread or a document opened beside the chat.

### Changed

- A coordinator opens in Coding, beside the sidebar, instead of in an app of its own. Those you have open there too.
- In a small window the chat, the threads and the context are tabs, as on a phone.
- What the work is for is written in Pi's Instructions, also in the form that makes a coordinator, and agents making one
  give `instructions` instead of `goal`, where they are Admin.
- The coordinator and its threads are told in far fewer words how to work here.
- The coordinator reads a thread with one tool, `read`: its latest messages, those after one, or one whole. It took the
  place of `answers` and `message`.
- A thread starts with its brief alone; `start` has no `words` any more.
- Of a thread's long answer the coordinator reads the start and the end, and the rest when it needs it. The chat still
  has all of it.
- The coordinator is told that there is room for refused work, and no longer why.
- The coordinator's name, **Share** and **Set up** are in one row over the chat.
- Threads no longer make worktrees by themselves: they work in the folder they were started in.
- **Threads at once** moved there from each coordinator's own settings. One you had changed is 4 again: set it anew.

### Removed

- The goal. One you had written is gone: add it to the coordinator's instructions.
- The Coordinator app, with its tile on Home and its list of all coordinators: they are in the sidebar.

### Fixed

- A thread that asked for something else than an answer (Admin, a sign-in) is heard of again when its run ends.

## [0.2.0]

### Added

- The coordinator is told when there is room again for work it was refused.
- **Coordinator tools** in a place's settings: whether agents there may make coordinators.
- The coordinator can read what was said in a thread, and a long message whole.

### Changed

- A report is kept until the coordinator has it: once per run, never sent to another place, and not lost when someone
  stops the coordinator.
- When something happened in a thread unseen (the plugin was off, the thread was elsewhere), the coordinator is told in
  one line when, and reads the thread before it acts.
- The coordinator starts every piece of work at once instead of holding some back by itself.
- A report names the question a person answered, whole, with its choices.
- A thread the coordinator started counts for the limit while Private, and so does one with only a subagent at work.

### Fixed

- A coordinator inside another one shows its own chat.
- A guest of one thread can no longer read the place's goal and limit.
- A coordinator's session deleted while the plugin was off is made anew.
- An answered thread at work again no longer says that it waits, and an opened report no longer repeats its start.

## [0.1.0]

### Added

- Coordinators: a place with one conversation that starts threads, each a session of its own, and a list of what every
  thread needs from you, with its questions answered in place.
- The app on Home: every coordinator you can open, what waits for you first, and New.
- Reports that carry what people wrote and answered in a thread, and links to what it made.
- A limit on how many threads work at once, kept by the server.
- An agent tool that makes a coordinator.
