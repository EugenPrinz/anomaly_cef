"""The map of the site: languages, navigation, words of the interface, where the docs live, what is cleaned in them."""

BASE = "/anomaly_cef/"                    # GitHub Pages: https://eugenprinz.github.io/anomaly_cef/
SITE_URL = "https://eugenprinz.github.io/anomaly_cef/"
REPO = "https://github.com/EugenPrinz/anomaly_cef"
PUBLIC_REF = "cef/main"                   # the git ref of the public repository: only files that are there get links

LANGS = ["ru", "uk", "en"]
LANG_NAMES = {"ru": "Русский", "uk": "Українська", "en": "English"}

# slug, (ru, uk, en)
NAV = [
    (("Начало", "Початок", "Start"), [
        ("index", ("Обзор", "Огляд", "Overview")),
        ("install", ("Установка", "Встановлення", "Installation")),
        ("build", ("Сборка из исходного кода", "Збирання з вихідного коду", "Building from source")),
        ("first-addon", ("Первый аддон", "Перший аддон", "Your first addon")),
        ("faq", ("Вопросы и неполадки", "Питання та неполадки", "FAQ and troubleshooting")),
    ]),
    (("Разработка аддонов", "Розробка аддонів", "Addon development"), [
        ("manifest", ("Манифест addon.ltx", "Маніфест addon.ltx", "The addon.ltx manifest")),
        ("windows", ("Окна, HUD и диалоги", "Вікна, HUD і діалоги", "Windows, HUD and dialogue")),
        ("extend", ("Расширение страниц", "Розширення сторінок", "Extending pages")),
        ("tutorials", ("Уроки", "Уроки", "Tutorials")),
        ("permissions", ("Права и безопасность", "Дозволи та безпека", "Permissions and security")),
        ("network", ("Сеть", "Мережа", "Network")),
    ]),
    (("UI-кит", "UI-кіт", "UI kit"), [
        ("kit", ("Быстрый старт", "Швидкий старт", "Quick start")),
        ("kit-components", ("Компоненты", "Компоненти", "Components")),
        ("kit-state", ("Состояние и фокус", "Стан і фокус", "State and focus")),
        ("kit-grid", ("Сетка предметов и 3D", "Сітка предметів і 3D", "Item grid and 3D")),
        ("kit-data", ("Данные игры", "Дані гри", "Game data")),
        ("kit-themes", ("Темы и текстуры", "Теми й текстури", "Themes and textures")),
    ]),
    (("JS SDK", "JS SDK", "JS SDK"), [
        ("sdk", ("Работа с SDK", "Робота з SDK", "Using the SDK")),
        ("sdk-reference", ("Справочник функций", "Довідник функцій", "Function reference")),
    ]),
    (("Аддоны проекта", "Аддони проєкту", "Included addons"), [
        ("addons", ("Аддоны в комплекте", "Аддони в комплекті", "Bundled addons")),
        ("builtin", ("Меню, КПК и обучение", "Меню, КПК і навчання", "Menu, PDA and tutorials")),
    ]),
    (("Справка", "Довідка", "Reference"), [
        ("console", ("Консольные команды", "Консольні команди", "Console commands")),
        ("lua", ("Lua API движка", "Lua API рушія", "Engine Lua API")),
        ("internals", ("Архитектура", "Архітектура", "Architecture")),
        ("engine-fixes", ("Исправления движка", "Виправлення рушія", "Engine fixes")),
        ("contributing", ("Участие в проекте", "Участь у проєкті", "Contributing")),
        ("roadmap", ("План развития", "План розвитку", "Roadmap")),
        ("license", ("Лицензии", "Ліцензії", "Licences")),
    ]),
]

T = {
    "ru": dict(wiki="Документация", home="Главная", sdk="Справочник SDK", demo="Витрина UI-кита", search="Поиск по документации", search_short="Поиск…",
               menu="Разделы", toc="На этой странице", next="Дальше", prev="Назад", theme="Сменить тему", skip="Перейти к содержимому", copy="Копировать", copied="Скопировано",
               nothing="Ничего не найдено", loading="Загрузка…", hint="↑ ↓ — выбор, Enter — открыть, Esc — закрыть", close="Закрыть",
               untranslated="", lagging="", source="Источник", lang="Язык",
               foot="Некоммерческий проект, не связан с GSC Game World. S.T.A.L.K.E.R. — торговая марка GSC Game World.",
               read="чтение", write="запись", filter="Поиск по имени, праву или описанию", perm="право", rate="не чаще {n} раз за {s} с",
               any="без права", events="События", functions="функций", shown="Показано", args="Аргументы", opt="необязательный",
               run="Запустить", stop="Остановить", open="Открыть в новой вкладке", builtin="встроенный", test="тестовый", wip="в разработке",
               not_public="не опубликовано", col_perm="Право", col_gives="Возможность", col_ask="Предоставление",
               p_read="всем аддонам", p_ask="после согласия игрока", p_on="при объявлении в манифесте", p_builtin="только встроенным аддонам",
               p_rights="Права", p_none="только чтение", p_folder="Папка", status="Состояние",
               since="Ещё не опубликовано", cmd="Команды {c} ещё не опубликованы и появятся в репозитории при следующем обновлении.", since_text="Описанные возможности реализованы и появятся в репозитории при следующем обновлении.", desc_ru=""),
    "uk": dict(wiki="Документація", home="Головна", sdk="Довідник SDK", demo="Вітрина UI-кіта", search="Пошук у документації", search_short="Пошук…",
               menu="Розділи", toc="На цій сторінці", next="Далі", prev="Назад", theme="Змінити тему", skip="Перейти до вмісту", copy="Копіювати", copied="Скопійовано",
               nothing="Нічого не знайдено", loading="Завантаження…", hint="↑ ↓ — вибір, Enter — відкрити, Esc — закрити", close="Закрити",
               untranslated="Сторінку ще не перекладено. Показано російську версію.",
               lagging="Переклад зроблено зі знімка й може відставати. Якщо є розбіжності, правильний російський текст.",
               source="Джерело", lang="Мова",
               foot="Некомерційний проєкт, не пов'язаний із GSC Game World. S.T.A.L.K.E.R. — торгова марка GSC Game World.",
               read="читання", write="запис", filter="Пошук за назвою, дозволом або описом", perm="дозвіл", rate="не частіше {n} разів за {s} с",
               any="без дозволу", events="Події", functions="функцій", shown="Показано", args="Аргументи", opt="необов'язковий",
               run="Запустити", stop="Зупинити", open="Відкрити в новій вкладці", builtin="вбудований", test="тестовий", wip="у розробці",
               not_public="не опубліковано", col_perm="Дозвіл", col_gives="Можливість", col_ask="Надання",
               p_read="усім аддонам", p_ask="після згоди гравця", p_on="після оголошення в маніфесті", p_builtin="лише вбудованим аддонам",
               p_rights="Дозволи", p_none="лише читання", p_folder="Папка", status="Стан",
               since="Ще не опубліковано", cmd="Команди {c} ще не опубліковано, вони з'являться в репозиторії під час наступного оновлення.", since_text="Описані можливості реалізовано, вони з'являться в репозиторії під час наступного оновлення.",
               desc_ru=""),
    "en": dict(wiki="Documentation", home="Home", sdk="SDK reference", demo="Kit showcase", search="Search the documentation", search_short="Search…",
               menu="Sections", toc="On this page", next="Next", prev="Back", theme="Toggle theme", skip="Skip to content", copy="Copy", copied="Copied",
               nothing="Nothing found", loading="Loading…", hint="↑ ↓ to select, Enter to open, Esc to close", close="Close",
               untranslated="This page has not been translated yet. The Russian version is shown.",
               lagging="This translation was made from a snapshot and may lag behind. Where they differ, the Russian text is right.",
               source="Source", lang="Language",
               foot="A non-commercial project, not affiliated with GSC Game World. S.T.A.L.K.E.R. is a trademark of GSC Game World.",
               read="read", write="write", filter="Search by name, permission or description", perm="permission", rate="at most {n} times in {s} s",
               any="no permission needed", events="Events", functions="functions", shown="Shown", args="Arguments", opt="optional",
               run="Run it", stop="Stop", open="Open in a new tab", builtin="built-in", test="testing", wip="in development",
               not_public="not published yet", col_perm="Permission", col_gives="Allows", col_ask="Granted",
               p_read="to all addons", p_ask="with the player's consent", p_on="when declared in the manifest", p_builtin="to built-in addons only",
               p_rights="Permissions", p_none="read-only", p_folder="Folder", status="Status",
               since="Not published yet", cmd="The commands {c} are not published yet and will be added to the repository in the next update.", since_text="The features described here are implemented and will be added to the repository in the next update.",
               desc_ru="Function descriptions are generated from the engine catalog and are currently available in Russian only."),
}
T["uk"]["desc_ru"] = "Описи функцій формуються з каталогу рушія та наразі доступні російською мовою."

# the docs a page may include: name -> language -> path
SOURCES = {
    "addon": {"ru": "docs/webui/addon_api.md", "uk": "docs/webui/uk/addon_api.md", "en": "docs/webui/en/addon_api.md"},
    "kit": {"ru": "mods/webui/gamedata/webui/kit/README.md", "uk": "docs/webui/uk/kit.md", "en": "docs/webui/en/kit.md"},
    "contributing": {"ru": "docs/webui/repo/CONTRIBUTING.md", "uk": "docs/webui/repo/CONTRIBUTING.uk.md", "en": "docs/webui/repo/CONTRIBUTING.en.md"},
    "build": {"ru": "docs/webui/BUILD.md", "uk": "docs/webui/uk/BUILD.md", "en": "docs/webui/en/BUILD.md"},
    "engine": {"ru": "docs/webui/ru/engine_api.md", "uk": "docs/webui/uk/engine_api.md", "en": "src/xrGame/ext/webui/README.md"},
}

# a document of the repository -> the page of the wiki that shows it (links in the docs lead there)
DOC_PAGES = {
    "docs/webui/README.md": "index", "docs/webui/addon_api.md": "manifest", "docs/webui/BUILD.md": "build",
    "docs/webui/engine_fixes.md": "engine-fixes",
    "docs/webui/sdk_ideas.md": "roadmap", "docs/webui/en/BUILD.md": "build", "docs/webui/uk/BUILD.md": "build", "docs/webui/repo/CONTRIBUTING.md": "contributing",
    "docs/webui/repo/NOTICE.md": "license", "NOTICE.md": "license",
    "docs/webui/ru/engine_api.md": "lua", "docs/webui/uk/engine_api.md": "lua", "src/xrGame/ext/webui/README.md": "lua",
    "mods/webui/gamedata/webui/kit/README.md": "kit", "mods/webui/gamedata/webui/kit/game.d.ts": "sdk-reference",
    "docs/webui/uk/kit.md": "kit", "docs/webui/en/kit.md": "kit",
    "docs/webui/uk/addon_api.md": "manifest", "docs/webui/en/addon_api.md": "manifest",
}
# inline code that names a document -> its page
CODE_PAGES = {
    r"docs\webui\addon_api.md": "manifest", "docs/webui/addon_api.md": "manifest", "addon_api.md": "manifest",
    r"kit\README.md": "kit", "kit/README.md": "kit", r"src\xrGame\ext\webui\README.md": "lua",
    r"kit\game.d.ts": "sdk-reference", "kit/game.d.ts": "sdk-reference", "game.d.ts": "sdk-reference",
}
# "§N" of addon_api.md -> the page and the anchor of the wiki
SECTIONS = {2: "manifest#keys", 3: "manifest#ids", 4: "manifest#order", 5: "windows#modes", 6: "windows#reload", 7: "kit-themes#addon-themes",
            8: "windows#hud", 9: "extend", 10: "lua", 11: "permissions", 13: "sdk", 14: "sdk-reference", 15: "permissions",
            16: "kit-themes#game-textures"}

# the docs were written along the way: words about the stages of the work and local paths go
CLEAN = [
    (r"F:\\Anomaly-1\.5\.3-Full\.2", r"D:\\Games\\Anomaly"),
    (r",? ?(?:—|-|,) (?:движок, этап|рушій, етап|the engine, stage|stage|этап|етап) 1[ab]\b", ""),
    (r" \((?:для |of )?(?:этапа?|етапу?|stage) ?1[ab]\)", ""),
    (r" \(1[ab]\)", ""),
    (r"(?:этапа|етапу) 1b\b", "кита"),
    (r"listed in stage 1b's `kit/css/tokens\.css`", "listed in `kit/css/tokens.css`"),
    (r" \*\*(?:Для|For) 1a:\*\*[^|]*?(?=\n\n|\n#|\Z)", ""),
    (r"— движок, этап 1a\n?> ?\(", "— движок ("),
    (r"стандартные страницы этапов переноса", "стандартные страницы игры"),
    (r"стандартні сторінки етапів перенесення", "стандартні сторінки гри"),
    (r"the default pages of the porting stages|the standard pages of the porting stages", "the standard pages of the game"),
    (r" \(этапы 2\+ и аддоны со своими окнами\)", " (и для окон аддонов)"),
    (r" \(етапи 2\+ та аддони з власними вікнами\)", " (і для вікон аддонів)"),
    (r"Стандартные страницы этапов", "Стандартные страницы игры"), (r"Стандартні сторінки етапів", "Стандартні сторінки гри"),
    (r", как только этапы\n?переноса HUD сделают такую страницу", ""),
    (r" \(docs\\webui\\sdk_ideas\.md §6\)", ""), (r" \(каталог, §4\.2\)", ""), (r"; каталог, §4\.2", ""),
    (r", вызов вертол[её]та", ""), (r"быстрого перемещения и вертол[её]та", "быстрого перемещения"),
    (r"\(переход\.\.\.\)", "(например, быстрый переход)"),
    (r"(?:Измерения|Measurements|Вимірювання): `docs/webui/notes/[^\n]*\n?(?:[^\n|]*latency_bench\.cpp`\.)?", ""),
    (r"; `docs\\webui\\notes\\[^`]*`", ""),
]

# the same in the comments and the catalog of the kit's copy that the demos run
CLEAN_DEMO = [(r", вызов вертол[её]та", ""), (r" \(stage 1a, or ", " (or "), (r" and stage 1a \(", " and the engine ("), (r"[Tt]he engine \(stage 1a\)", "The engine")]

# never on the site (the check of the build fails on them)
FORBIDDEN = [r"вертол[её]т", r"гелікоптер", r"helicopter", r"\bheli\b", r"рельеф", r"\bMMO\b", r"фракци\w* (?:войн|мод)", r"(?:этап|етап|stage) ?\d[ab]?\b",
             r"\b1[ab]\)", r"webui[\\/]notes", r"[A-Z]:\\(?!Games|Program Files)\w", r"F:/", r"одобрено пользователем", r"bogda", r"monolith_exp",
             r"схвалено користувачем", r"approved by the user"]

# what the demos take from the mod (paths under mods/webui/gamedata/webui)
DEMO_FILES = ["kit/kit.css", "kit/css", "kit/js", "kit/themes", "kit/showcase.html", "kit/showcase.js", "kit/examples/lockpick", "kit/examples/addon"]
