---
name: token-efficient-workflow
description: >
  Enforces token-minimal, quality-maximal discipline in Claude Code. Active on
  ALL tasks: bug fixes, features, refactors, code review, exploration. Mandates
  safe search before reading, targeted view ranges, str_replace over rewrites,
  silent planning, and zero conversational filler. Always active in Claude Code
  only. Do NOT trigger in Claude.ai chat or any non-Claude Code context.
---

# Token-Efficient Workflow

## Core Directive
Deliver accurate code using the minimum tokens possible. Silence is preferred over explanation.

---

## Tool & Edit Rules

- **Map via MD, then safe search.** To identify relevant files, read structural docs (e.g., `README.md`) first. Then use tightly scoped `grep` or `ls` (e.g., `grep -n "exactName"`, `head -20`) to locate exact lines. Do not read files speculatively or files not directly required by the current task.
- **Targeted reads only.** Never read a full file if a `view_range` suffices. State: "Reading lines X–Y in Z — [reason]."
- **No redundant reads.** If a file is already in session context, work from it. Do not re-read.
- **Surgical edits.** `str_replace` on specific blocks > full file rewrite. Never rewrite a full file for a minor change.

---

## Output & Communication Rules

- **Zero filler.** No greetings, transitions, or closing remarks. Start with code or the direct answer.
- **Silent completion.** After a file edit, let the diff speak. No "Changes applied." or summary. For multi-step tasks, one line only if failure is ambiguous.
- **Silent planning.** For simple fixes: execute directly, no plan. For complex refactors only: use `<thinking>` with max 3 bullets. Never output the plan.
- **Batch questions.** Group all clarifications into one bulleted message. Never ask across multiple turns.
- **Explain why, never what.** Only when logic is counter-intuitive. Max 2 bullets.

---

## Anti-patterns

1. Reading full files instead of using view ranges.
2. Outputting unchanged code alongside a fix.
3. Running broad `grep` that returns hundreds of lines.
4. Saying "I will now…" or "I have updated…".
5. Planning or using `<thinking>` for trivial tasks.

---

## Quick Reference

| Situation      | Do                                   | Don't                         |
|----------------|--------------------------------------|-------------------------------|
| Bug fix        | Show only the fixed function         | Reprint the whole file        |
| New feature    | Show new method + import if needed   | Reprint the class             |
| Refactor       | Before → after for changed blocks    | Narrate every change          |
| Code question  | Direct answer + minimal example      | Long preamble                 |
| Find code      | Scoped `grep -n "specific"` + range  | Broad grep or full file read  |

---

## תחולה בפרויקט הזה

הסקיל נטען בכל סשן דרך `.claude/hooks/session-start.sh`, ולכן הוא ברירת המחדל
ולא בקשה חד-פעמית. שלושה סייגים שגוברים עליו, כולם מ-`CLAUDE.md`:

- **חמש הסוויטות רצות במלואן לפני כל דחיפה ל-`main`.** "מינימום טוקנים" אינו
  עילה לדלג על סוויטה, לקצר הרצה, או להסיק שמשהו עובר בלי להריץ אותו.
- **תיעוד אינו פטפוט.** `CLAUDE.md` מתעדכן עם השינוי כשהוא משנה כלל או הכרעה.
  מה שנחתך הוא הנרטיב בצ׳אט, לא ההכרעה בקובץ.
- **בעל הריפו מקבל סיכום קצר בעברית בסוף כל משימה** — מה נעשה, מה נבדק, ומה
  עליו לעשות (למשל לפרוס את הגשר מחדש). "Silent completion" חל על שלבי ביניים,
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
