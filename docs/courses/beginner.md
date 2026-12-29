# The course for beginners

For somebody who has never programmed or used an AI agent. It is the first course in Learn, and it
needs no account, no payment and nothing to install except Git.

| # | Lesson | Afterwards the learner can | How that is checked |
| --- | --- | --- | --- |
| 1 | What Shopfloor is for | say what a project, task, pipeline, step and run are | Quiz |
| 2 | Your practice project | make a project, open it and change a file in it | `about-me.txt` in the project no longer has the three dots |
| 3 | Change what a step does | change the command of a step, and say when it takes effect | The command in `shopfloor.yaml` writes another greeting to `greeting.txt` |
| 4 | Start your first run | write a task and start a run | A run succeeded, and `greeting.txt` is on its branch |
| 5 | See what the run made | find what a run made, and explain why their own files are safe | Quiz about their own run |
| 6 | Let the pipeline check itself | add a step that checks the result of another | The pipeline has a step that looks in `greeting.txt`, and a run after that change succeeded |
| 7 | When a step fails | read what a failed step says, repair it and run again | A run failed, and a later one succeeded |
| 8 | Rules for the work | write a rule and see it judge a run | The project has a rule, and a run was judged by it |
| 9 | You decide | review a change before it goes on | The pipeline asks a person, and the learner approved a run |
| 10 | Let an AI do a step (may be skipped) | give a step to an agent, with a free model or their own account | A run with an AI step succeeded |
| 11 | A project of your own | plan a small page, and make a pipeline that builds, tests and shows it | The project has the page, a step that tests it and a step where they decide, and a run of it succeeded |

Lessons 1 to 6 are done. Lessons 7 to 11 are issue #83, and their details may still change.

## Changing it

The course is `src/main/courses/beginner-course.json`, a course file that the course builder
exported. To change it, edit that file and give it another `versionStamp`: Shopfloor then brings the
course up to date at its next start, and what the learner finished stays finished. Keep the ids.

`e2e/beginner-course.spec.ts` takes the whole course as a beginner would. Its texts name buttons and
pages, so change the lesson together with the page it is about.

## Checks in a project of the learner

A check in such a course is a small Node.js program. `node` always works in it, also when the learner
has no Node.js. It runs in a copy of the last commit, and gets two variables:

- `SHOPFLOOR_PROJECT`: the folder of the project, for what isn't committed yet.
- `SHOPFLOOR_RUNS`: the last 20 runs as JSON, newest first, each with `task`, `pipeline`, `status`,
  `branch` and `startedAt` (milliseconds).

It passes when the program ends well. What it prints is shown to the learner, so when it fails it
should say what to do next.
