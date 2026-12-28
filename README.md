# Coordinator

One conversation that never ends, with a coordinator: you write everything there. It answers quick things itself and
starts a thread for each piece of work, several at once. Beside the chat you see which threads work, which are done and
which wait for you, and you answer a thread's question right there. Experimental: it changes as we use it.

![A coordinator in Coding, beside the sidebar: the chat, where one message started three threads and one reported back, and next to it the threads, one of them asking how strong black tea should be.](docs/coordinator.png)

*Pi Roam is real, its model's answers are scripted.*

## Install

Into a running Pi (Pi Roam 1.12 or newer): **Add plugin** on the Plugins page with this repository's address, or from a
terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-coordinator
```

It makes no coordinator by itself, only two Global settings: **Coordinator**, how many threads work at once and where
their worktrees go, and **Coordinator tools**, the switch for the tool with which agents make one. Use
**+ New** in Coding's sidebar or in any place, then Coordinator. An agent makes one when asked to, where it may make
places.

## How it works

- **A coordinator** is a place. It holds the coordinator's own session, the chat, and its threads: ordinary sessions
  right beside it. So a thread can be opened, written to (also while it works), stopped, given another model or machine,
  renamed, moved, shared and archived as any session. You can start one yourself; the coordinator knows of it.
- **Where it is:** in Coding, a row in the sidebar with its threads below it, and a number on it while some of them wait
  for you, else the moving dots while something works there. Pressed, it shows its chat with the panel beside it,
  Threads and Context. Drag the line between them to give either more room; double-click it to put it back. In a small
  window and on a phone they are tabs instead.
- **Beside or whole:** a thread opened from the chat or the list opens beside the chat, **Open in full** gives it the
  whole screen; opened from the sidebar it is there at once.
- **Threads** is the list, by what each needs from you: waiting for you (it asks you something, or it failed), working,
  new for you, idle, and resolved (marked so by you or the coordinator, or quiet for a week). A row says in a sentence
  where the thread stands.
- **Context** has the instructions that apply here and, under **Made here**, the documents, widgets and boards made here
  and in the threads.
- **Reports:** when a thread's run ends, the coordinator reads its answer and checks it against what was asked. The chat
  shows a line with links to the thread and to what it made. A thread that only answered you in itself reports nothing,
  but the next report says what people wrote and answered there.
  Of an answer longer than 4,000 characters the coordinator gets the start and the end, and reads the rest in the thread
  when it needs it; the chat has all of it.
  A report comes once per run and waits while it can't be told: the coordinator's session is archived or elsewhere, or
  the thread is Private.
- **Worktrees:** to change code in parallel with other threads, a thread gets a git worktree of its own, on a new branch
  `coordinator/<name>`, made before the thread starts; the coordinator decides which threads need one. The branch starts from what is checked out in
  the threads' folder, or from a branch, tag or commit you name, which stays as it is. Nothing is fetched, and changes
  you haven't committed don't come along.
- **Threads at once** is how many threads of a coordinator may work at the same time, 4 at first, kept by the server.
  Every working thread counts, one with a busy subagent too, but only what the coordinator starts or wakes is held back;
  what people start or write to always runs. Refused for want of room, the coordinator is told once there is some, up to
  a minute after the limit was raised.
- **Worktree folder** is a full path, one from the home folder (`~/worktrees`) or one from the repository
  (`../worktrees`; inside the repository, have git ignore it). Each repository gets a folder in it. Left empty,
  worktrees go in a folder of Pi's on the threads' machine.
- **Both are in the setting Coordinator**: set them in the Global settings, and **Override here**, both together, in a
  project's or a coordinator's. Disabled there, they are as they were at first.
- **Instructions** say what the work is for and how it is done; the coordinator and every thread read them. They are Pi's
  own: write the first ones as you make the coordinator, add, rename and delete them in Context. Those from the project
  and from Global apply here too, folded there with where they are from, and are changed where they live.
- **Ask for a change in the chat** ("from now on, British English in every note") and the coordinator proposes it: a card
  shows the new text and what it replaces, and it is written only once an Editor approves it. It can propose changes only
  of this coordinator's own instructions, and nothing is written when they were changed or deleted meanwhile. It hears of
  a change that isn't written; one that is, it reads with its instructions.
- **Set up** opens the place's Settings: models, machines and the rest are Roam's own. With a plugin
  installed that draws places and their settings, it may open there instead.

## Who sees and does what

Everybody in the place shares one coordinator. Who may read the chat reads the reports of all threads there, also
someone the chat's session alone was shared with. Their role in the place decides:

| Role | May |
| --- | --- |
| Viewer | read the chat, the threads and the list |
| Participant | also write in the chat and the threads, answer questions, resolve threads |
| Editor | also add and change instructions, approve a proposed change of them, set the limit and the worktree folder here, start threads, change models and machines |

- **Waiting for you** is each person's own: the questions they may answer. Someone who joins after a question was asked
  isn't asked that one.
- Threads the coordinator starts belong to nobody: everybody in the place uses them by their role there.
- **A session made Private** is its people's alone while it is: the coordinator doesn't see it and hears nothing from it.
  Those who do see it find it in the list with a lock. Shared again, all of it can be read by everyone here, as in any
  session, and what it had to report is reported. A thread the coordinator started still counts for the
  limit while Private; any other Private session doesn't, as being held back by it would tell that it is there.
- **Sharing one thread** shows someone that thread and nothing else of the place. The instructions that
  apply to the thread are no exception: they come down to it, so that person can read the coordinator's, the project's
  and Global's in the thread's Settings. Share a thread only with people who may.

## Limits

- Threads without a worktree share the place's folder, those people start themselves among them: ask such a thread for a
  worktree when it should have one.
- Worktrees and their branches stay until you remove them (`git worktree remove <folder>`, then
  `git branch -d <branch>`), also when a thread is resolved, archived or deleted. They hold only what git tracks: a
  thread installs dependencies itself, and files such as `.env` aren't copied.
- A proposed change is written right after Pi was asked whether it still may be: somebody saving the same instructions in
  that very moment is overwritten, as when two people save at once.
- It knows nothing of pull requests, and it sends no notifications.
- Work beyond the limit waits in the coordinator's head, not in the list.
- What the coordinator and the threads do well depends on the model: they are told how to work, not made to.
- Only a run whose end the plugin saw is reported. What a thread did while the plugin was off, or in another place, isn't
  pieced together: within about a minute the coordinator gets one line saying when it missed something, and is told to
  read the thread before acting on it. A thread it never heard of gets no such line; `look` lists it.
- When an update falls between a long question and its answer, a report may know only the question's start. It says so,
  and the coordinator is told to read the thread first.
- The list shows lines and marks for the newest 5,000 live threads.
- The coordinator's session keeps the folder it was made with when the place's default folder changes: change it below
  its message box.
- A coordinator's session deleted for good is made anew, empty. In the Archive it stays the coordinator's: restore it.

## For agents

`badlogic__coordinator__workspace__make({ workspace, name, instructions?, location?, private? })` makes a coordinator, from any
session, with `instructions` only where that session's agents are Admin, as Pi asks of agents making any; a place's **Coordinator tools** switch it off for the agents there. A coordinator's own session has `start`,
`tell`, `look`, `read`, `stop`, `resolve` and `propose` in `badlogic__coordinator__coordinator`, a thread
has `note`; `api("badlogic__coordinator__coordinator")` describes them.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
# the coordinator in a real browser (a Chromium at CHROMIUM_BIN), leaving screenshots in a folder:
CHROMIUM_BIN=<chromium> COORDINATOR_SHOTS=<folder> npm run test:page
```
