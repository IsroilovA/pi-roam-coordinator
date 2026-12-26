# Coordinator

One conversation that never ends, with a coordinator: you write everything there. It answers quick things itself and
starts a thread for each piece of work, several at once. Beside the chat you see which threads work, which are done and
which wait for you, and you answer a thread's question right there. Experimental: it changes as we use it.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/coordinator-still.png">
  <img src="docs/coordinator.webp" alt="One message asks for two tea notes and a price comparison. Three threads start beside the chat, one asks how strong black tea should be and is answered in the list, their reports come into the chat, and the finished price table is opened.">
</picture>

*The app is real, its model's answers are scripted.*

## Install

Into a running Pi (Pi Roam 1.12 or newer): **Add plugin** on the Plugins page with this repository's address, or from a
terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-coordinator
```

It makes nothing by itself. Press its tile on Home, then **New coordinator**; or **+ New** in any place, then
Coordinator. An agent makes one when asked to, where it may make places.

## How it works

- **A coordinator** is a place. It holds the coordinator's own session, the chat, and its threads: ordinary sessions
  right beside it. So a thread can be opened, written to (also while it works), stopped, given another model or machine,
  renamed, moved, shared and archived as any session. You can start one yourself; the coordinator knows of it.
- **Threads** is the list, by what each needs from you: waiting for you (it asks you something, or it failed), working,
  new for you, idle, and resolved (marked so by you or the coordinator, or quiet for a week). A row says in a sentence
  where the thread stands.
- **Context** lists the documents, widgets and boards made here and in the threads.
- **Reports:** when a thread's run ends, the coordinator reads its answer and checks it against what was asked. The chat
  shows a line with links to the thread and to what it made. A thread that only answered you in itself reports nothing,
  but the next report says what people wrote and answered there.
  Reports are read off the thread's own history, so one comes once, also when the plugin was off or updated meanwhile.
- **The limit:** how many threads work at once (4 at first) is kept by the server. Every working thread counts, one with
  a busy subagent too, but only what the coordinator starts or wakes is held back; what people start or write to always
  runs. Refused for want of room, the coordinator is told once there is some. The line under the name opens the limit
  and the goal, which every thread reads.
- **Set up** opens the place's Settings: models, machines, instructions and the rest are Roam's own. With a plugin
  installed that draws places and their settings, it may open there instead.

## Who sees and does what

Everybody in the place shares one coordinator. Their role there decides:

| Role | May |
| --- | --- |
| Viewer | read the chat, the threads and the list |
| Participant | also write in the chat and the threads, answer questions, resolve threads |
| Editor | also change the goal and the limit, start threads, change models and machines |

- **Waiting for you** is each person's own: the questions they may answer. Someone who joins after a question was asked
  isn't asked that one.
- Threads the coordinator starts belong to nobody: everybody in the place uses them by their role there.
- **A session made Private** is its people's alone: the coordinator doesn't see it, reads nothing of it and hears nothing
  from it. Those who do see it find it in the list with a lock. A thread the coordinator started still counts for the
  limit while Private; any other Private session doesn't, as being held back by it would tell that it is there.
- **Sharing one thread** shows someone that thread and nothing else of the place. Its agent knows the place's goal,
  though, and may repeat it: share a thread only with people who may know it.
- The app's list on Home shows every coordinator you can open, wherever it is.

## Limits

- Threads share the place's folder. A thread that changes code is told to work in a git worktree of its own; the plugin
  makes none and cleans none up.
- It knows nothing of pull requests, and it sends no notifications.
- Work beyond the limit waits in the coordinator's head, not in the list.
- What the coordinator and the threads do well depends on the model: they are told how to work, not made to.
- A report that couldn't come as its run ended (the plugin was off, a worker died, the coordinator's session was
  archived or moved elsewhere) comes within about a minute once everything is back.
- What a thread did while it was Private, or in another place, is never reported, also not later.
- After an update in the middle of a long question, a report may know only the question's start. It says so, and the
  coordinator is told to read the thread before acting on the answer.
- The coordinator's session keeps the folder it was made with when the place's default folder changes: change it below
  its message box.
- A coordinator's session deleted for good is made anew, empty. In the Archive it stays the coordinator's: restore it.

## For agents

`badlogic__coordinator__workspace__make({ workspace, name, goal?, location?, private? })` makes a coordinator, from any
session; a place's **Coordinator tools** switch it off for the agents there. A coordinator's own session has `start`,
`tell`, `look`, `answers`, `read`, `stop` and `resolve` in `badlogic__coordinator__coordinator`, a thread has `note`;
`api("badlogic__coordinator__coordinator")` describes them.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
# the app in a real browser (a Chromium at CHROMIUM_BIN), leaving screenshots in a folder:
CHROMIUM_BIN=<chromium> COORDINATOR_SHOTS=<folder> npm run test:page
```
