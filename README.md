# MONEYTRACE — אפליקציית ניהול כספים אישית ועסקית

MONEYTRACE היא אפליקציה בעברית (RTL), בעיצוב כהה ומותאם למובייל, לניהול הכנסות, הוצאות ותמונה פיננסית אישית — עם סביבת עבודה עסקית נפרדת.

## הרצה מקומית

```bash
python3 -m http.server 8080
```

פתח `http://localhost:8080`. תכונות PWA, התחברות וסנכרון דורשות סביבת HTTPS בפריסה (או localhost בפיתוח).

## מה קיים באפליקציה

- לוח בקרה להכנסות, הוצאות ויתרה מחושבת.
- הוספה, עריכה ומחיקה של תנועות.
- חיפוש לפי בית עסק וסינון לפי סוג וקטגוריה.
- ייבוא וייצוא CSV וגיבוי/שחזור JSON.
- תקציבים חודשיים לפי קטגוריה, עם אזהרה בהתקרבות ל־80% והתראה על חריגה.
- יעדי חיסכון ומעקב אחר סכום שהצטבר.
- זיהוי היוריסטי של מנויים וחיובים חוזרים.
- תובנות מקומיות, תחזית הוצאות ומחשבון חיסכון.
- MONEYTRACE Intelligence 5.0: ציון בריאות פיננסית אינדיקטיבי, תחזית סוף חודש, זיהוי הוצאות חריגות אפשריות, חיובים חוזרים ודוח חודשי להורדה — כל הניתוח מחושב מקומית בדפדפן.
- Business Intelligence: סיכום הכנסות, הוצאות, רווחיות, חשבוניות פתוחות ומלאי נמוך במרחב העסקי.
- Business Accounting: יומן פקודות כפול, אימות איזון חובה/זכות, ביטול באמצעות פקודה נגדית, מאזן בוחן, דוח רווח והפסד ומאזן בסיסי — עם ייצוא CSV.
- Business cloud foundation: Supabase migration עם עסקים מרובי-משתמשים, תפקידים, RLS, יומן ביקורת ו-RPC מאומת לפרסום פקודות.
- AI Coach מקומי; תשובות GPT דורשות פונקציית Supabase מאובטחת ומפתח API בצד השרת.
- מצב עסקי לניהול לקוחות, ספקים, דרישות תשלום ומלאי.
- התחברות Supabase וסנכרון תנועות אישיות והעדפות פיננסיות מסוימות לחשבון המחובר.
- Business Mode שומר את סביבת העסק בנפרד ומסנכרן תמונת מצב לחשבון Supabase המחובר, כולל מצבי סנכרון ושחזור במקרה של כשל או התנגשות.
- PWA עם manifest ו-service worker, וכן קבצי הכנה ל־Capacitor.

## מגבלות חשובות

- נתוני ההדגמה פיקטיביים. יש למחוק אותם ולהזין נתונים משלך לפני הסתמכות על הדוחות.
- ללא התחברות, הנתונים נשמרים במכשיר בלבד. בחשבון מחובר, תנועות אישיות והעדפות פיננסיות מוגדרות מסתנכרנות לחשבון; סביבת העסק מסתנכרנת בנפרד. סנכרון תלוי בזמינות הרשת, שירות Supabase ובהרשאות החשבון.
- כשל או התנגשות בסנכרון עשויים לעכב עדכון בין מכשירים. בדוק את מצב הסנכרון באפליקציה והורד גיבוי לפני בחירת גרסה בהתנגשות.
- דוחות הנהלת החשבונות הם דוחות ניהוליים המבוססים על פקודות שהוזנו ידנית. אין עדיין התאמות בנק, קליטת מסמכים, שכר, חישובי פחת או הגשת דיווחים לרשויות.
- אין חיבור Open Banking אמיתי לבנקים בישראל. ייבוא CSV/PDF אינו חיבור בנק.
- ה־AI Coach אינו שולח נתונים למודל GPT עד לפריסת פונקציית שרת ייעודית והגדרת `OPENAI_API_KEY` בצד השרת. אין להכניס מפתח פרטי לקובצי הדפדפן.
- אין להשתמש עדיין בנתוני לקוחות אמיתיים או לקבל החלטות פיננסיות על סמך האומדנים בלי בדיקות אבטחה, RLS וגיבוי.
- אין Firewall או הגדרת CSP שמבטיחים חסינות מפריצה. נדרשות בדיקות חדירה ובדיקת הרשאות בצד השרת לפני השקה מסחרית.

## מעטפת Android/iOS

נוספו `capacitor.config.json`, `package.json` ו־`package-lock.json` להכנת מעטפת Capacitor 8 (נדרש Node.js 22 ומעלה; התקנה עם `npm ci`). יש לפעול לפי `APP_STORE_RELEASE_GUIDE_HE.md` ו־`MOBILE_PUBLISH_FROM_PHONE_HE.md`.

## בדיקות אוטומטיות

GitHub Actions מריץ בדיקות תחביר JavaScript, תקינות קובצי JSON, מדיניות CSP ובדיקות בסיסיות למניעת הזרקת מזהים לתוך HTML. CodeQL מריץ סריקת אבטחה סטטית.


See [the architecture map](docs/ARCHITECTURE.md) for module ownership and repository organization.

## Loading and authentication architecture

- The initial page loads the transaction workspace and authentication runtime only.
- PDF.js is fetched only when a user selects a PDF statement.
- Insights, subscriptions, assistant, business accounting, and admin analytics are loaded on first navigation to their respective areas.
- Supabase Auth sessions persist on the current device with automatic token refresh; users remain signed in until they explicitly sign out. Email/password signup and Google OAuth share the same account-isolated cloud-loading flow. Email confirmation may be required depending on the Supabase Auth settings.
- Google OAuth uses Supabase Auth. Before enabling it in production, enable the Google provider in the Supabase dashboard, add the Google OAuth client ID/secret there, set Google Cloud's authorized redirect URI to `https://kkbbrqatyefevqbccxqp.supabase.co/auth/v1/callback`, and allow `https://solotzvi-commits.github.io/Moneytrace-/` in Supabase Auth's redirect URL allowlist.
- Email signup errors now distinguish invalid addresses and Supabase rate limits. The client does not bypass or weaken server-side rate limits.
