---
name: token-efficient-workflow
description: >
  Enforces token-minimal, quality-maximal discipline in Claude Code on ALL tasks: bug fixes,
  features, refactors, code review, exploration. Claude Code only; do NOT trigger in Claude.ai chat.
---

# Token-Efficient Workflow

Goal: correct code with minimal context growth. Input (file reads, command output, history) costs far more than prose — cut it first. Where `CLAUDE.md` says otherwise, `CLAUDE.md` wins.

## Finding code
- Start with Grep/Glob, never speculative reads. CLAUDE.md is already loaded; open README/docs when CLAUDE.md points to them for the area you are changing, or when the task needs them.
- Grep in `files_with_matches` mode first, then `content` with `-n` and `head_limit` on the hits only.
- Never read: `node_modules`, lockfiles, `dist`/`build`, `*.min.*`, `*.map`, generated files.
- Read with `offset`/`limit` around grep hits. Full read only for files under ~200 lines or when the whole file is the subject.
- Never re-read a file already in context unless something outside you changed it.
- Broad searches across many files or naming conventions: delegate to an Explore subagent and keep only its conclusion.

## Commands
- Cap output: `| tail -40`, `| head -40`, `-q`/`--silent`, terse reporters.
- While iterating, run the narrowest check: one test file or case, lint on changed files only. Before a commit or merge, run every check CLAUDE.md requires, in full.
- On failure, re-run only the failing target.

## Editing
- `Edit` on the smallest unique block. `Write` only for new files or rewrites of most of a file.
- Batch independent tool calls and edits in one turn.

## Planning
- When to plan, when to wait for approval and when to execute directly is set by CLAUDE.md. This skill adds no rule of its own.

## Output
- No greetings, recaps, "I will now…", "I have updated…". Never reprint unchanged code; the diff is the record.
- After edits: one line stating what was verified and the result (e.g. `tests/cart.test.js passed`, `lint: 2 errors in app.js`). If nothing was verified, say so.
- Failed tests, skipped steps and assumptions are always stated in full. The final report CLAUDE.md asks for is not filler.
- Explain only a non-obvious why; max 2 bullets.
- All clarifying questions in one message.

## תחולה בפרויקט הזה

הסקיל נטען בכל סשן דרך `.claude/hooks/session-start.sh`, ולכן הוא ברירת המחדל
ולא בקשה חד-פעמית. שלושה סייגים שגוברים עליו, כולם מ-`CLAUDE.md`:

- **חמש הסוויטות רצות במלואן לפני כל דחיפה ל-`main`.** "מינימום טוקנים" אינו
  עילה לדלג על סוויטה, לקצר הרצה, או להסיק שמשהו עובר בלי להריץ אותו.
- **תיעוד אינו פטפוט.** `CLAUDE.md`, או קובץ האזור ב-`docs/dev/`, מתעדכן עם השינוי כשהוא משנה כלל או הכרעה.
  מה שנחתך הוא הנרטיב בצ׳אט, לא ההכרעה בקובץ.
- **בעל הריפו מקבל סיכום קצר בעברית בסוף כל משימה** — מה נעשה, מה נבדק, ומה
  עליו לעשות (למשל לפרוס את הגשר מחדש). השורה האחת שאחרי עריכה חלה על שלבי ביניים,
  לא על הדיווח הסופי.

## לקחים מהריפו (כל אחד עלה בסשן אמיתי)

- **e2e לוקח כעשר דקות — הרצה אחת כשהכל מוכן**, לא תוך כדי עריכה. הרצה שהתחילה
  לפני שסיימתם לערוך את `tests/e2e.mjs` בודקת את הקובץ הישן ונזרקת.
- **בדיקה חדשה מוכחת בסקריפט קטן**, לא בעוד הרצה מלאה: אותה בדיקה מול הגשר המדומה,
  עם התיקון ובלעדיו (`git stash` או דריסת CSS/קוד בדף). ההרצה המלאה — פעם אחת בסוף.
- **עוזר חדש ב-`e2e.mjs` משתמש רק במה שהוגדר מעליו** (`until`, `waitText` וכו').
  `const` שעוד לא הוגדר מפיל את כל הצעדים שאחריו, ומבזבז הרצה שלמה.
- **`pkill -f <מחרוזת>` הורג גם את פקודת ה-shell שמכילה את המחרוזת** — וכל מה
  שבא אחריה באותה פקודה לא רץ. עוצרים משימת רקע ב-`TaskStop`, או `pkill` בפקודה נפרדת.
- **מוקאפ שמשתנה — עריכה, לא כתיבה מחדש** של הקובץ.
- **צעד ב-e2e יורש את מצב הדף מהצעד שלפניו** (לשונית, נתיב, גיליון). צעד חדש קובע
  במפורש את מה שהוא מניח — אחרת הוא נכשל על הנחה, ועולה עוד הרצה מלאה.
- **גיליון שנסגר נשאר ב-DOM כ-220ms** (אנימציה). גיליון שנפתח מתוך גיליון — מחכים
  ל-`document.querySelectorAll('.sheet').length === 1` לפני לחיצה בסלקטור משותף.
- **במוקאפ, סקריפט גלובלי לא משתמש בשמות של `window`** (`top`, `name`, `status`,
  `parent`…): `const top` נכשל ב"already declared" והעמוד יוצא ריק. שמות כמו `bar`.
- **לולאת המתנה `while pgrep -f "<מחרוזת>"` מוצאת את עצמה** (המחרוזת בשורת הפקודה שלה) ולא נגמרת
  עד פסק הזמן. ממתינים להרצת רקע בהודעת הסיום שלה, לא בלולאה.
- **כישלון לסירוגין: קודם להשוות מול קומיט ישן** (`git worktree add` + קישור ל-`node_modules`),
  באותו עומס. כך התברר שכישלון ב-pwa קדם לשינוי שנחשד. עומס מלאכותי — לכל היותר 3 תהליכונים:
  6 הפילו את הסשן.
- **קובץ דרייב שנכתב ישירות בבדיקה (`setContent`) — אחריו `bridge.clearCache()`**: הגשר קורא דרך המטמון, וממשיך להגיש את הישן. וגם `lastSeen` שנכתב כך — בעתיד (2030): הגשר דורס תאריך עבר בכל קריאה של טלפון בבדיקה,
  והסדר "נראה לאחרונה" יצא שונה ממה שנכתב.
- **צעד e2e שמוסיף מכשיר, משחק או פריט דרך הגשר — מוחק אותו בסופו**: צעדים מאוחרים סופרים (למשל "עוד לא אושר אף אחד" אחרי ביטול כל בעלי הגישה), ומכשיר שנשאר הפיל הרצה שלמה.
- **`locator(X, { hasText })` תופס גם אב שמכיל את הטקסט**, ו-`.first()` נוחת על שורה של כרטיס אחר. כרטיס מזהים ב-`filter({ has: <כותרת> })`, וממתינים ל-`.admin-body:not([inert])` לפני עריכה במסך הניהול.
- **סקריפט צילום מחוץ לבדיקות — `chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })`**: ה-playwright
  ב-`node_modules` חדש מהדפדפן שבתמונה, ו-`launch()` בלי נתיב נכשל ("Executable doesn't exist"). כמו ב-e2e.
- **מדידת גלילה הצידה ב-e2e — אחרי ש-`#view` סיים להחליק** (`#view.getAnimations()`): מעבר לשונית מזיז את המסך
  14px לרגע, ומדידה מיד אחרי הלחיצה רואה דף רחב מדי. במעבר ב-`goto` אין החלקה, ולכן סקריפט צילום לא תופס את זה.
- **צעד בסוף e2e לא מניח שה-`parent` עוד מאושר**: צעד "ביטול גישה" מבטל אותו. צופה מאוחר — מכשיר חדש, או המנהל.
- **קפיצת גלילה במסך החי לא מתוקנת ב-`scrollTo`.** החלפת `view.innerHTML` מתחת לאצבע מאפסת את הגלילה באייפון, והציור הבא כבר קורא 0. מעדכנים את הצמתים הקיימים. הכלל: מוקש «המסך החי לא קופץ» ב-`CLAUDE.md`.
