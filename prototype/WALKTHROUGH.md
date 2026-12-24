> **Out of date.** This describes the first prototype round. The current prototype is
> `prototype/v2/app.html`; the other files here are earlier explorations.

# Shopfloor prototype: walkthrough sheet

PROTOTYPE, throwaway. Open `index.html` in a browser. Left/right arrow keys switch direction
(A factory floor, B signal box, C assembly manual). No real data, nothing saved.

## Question being answered
Which world should Shopfloor live in, and does every planned feature have a natural place in it?

## Weaknesses found while drawing it
1. **No helper text vs. newcomers.** Primary users are new to agents and you want tutorials for
   everything. The drawing alone will not explain "bolted / levered / painted". Tutorials need
   their own visual form, and it is not designed yet.
2. **Comprehension check has no grader.** "Explain it in your own words" needs a model to judge it,
   which conflicts with "checks block, judges flag".
3. **Judgment flags have half a home.** A UI concern can be pinned on the preview. Clean-code and
   needless-test flags have nowhere to appear.
4. **The cockpit is the weakest screen.** The theme adds nothing to a code editor, and it competes
   with tools developers already use. Consider "inspect and fix" instead of a full IDE.
5. **Big pipelines will crowd.** Five machines and one loop already need care. Twenty agents need
   zoom or sub-lines.
6. **The plan never said where work enters.** Added "Orders" in A. Also missing from the plan:
   sign-in, cancelling a run, several waves at once, being notified while away.
7. **Override penalties may backfire.** People may demote a lever to paint to protect their score.
   Rule changes probably need a visible history.
8. **Drawn interfaces cost more to build.** Text in a scaled drawing does not reflow. Small windows,
   screen readers and long names need a plan before this becomes real code.

## Not drawn
Tutorial overlays, run animation from step to step, rule history, notifications, window resizing.

## For each screen, decide
Keep / change / cut, what is missing, and whether B or C does it better.

| Screen (A) | Open question |
|---|---|
| Yard | Are buildings readable with 15 projects? |
| Orders | Are quests, issues and tech-debt bosses one list? |
| Dock | Who settles contradicting imported instructions? |
| Rules | Are three physical strengths obvious without words? |
| Plans | Which templates ship first? |
| Build | Is the parts rack enough for dozens of tools? |
| Run | Which takeover actions are missing? |
| Review | Should the question block the pull request? |
| Workshop | How much editor do we really want? |
| Training | Lessons as playable floors: yes? |
| Ledger | Which one number matters most? |
| Controls | Are dials usable for numbers like budgets? |
