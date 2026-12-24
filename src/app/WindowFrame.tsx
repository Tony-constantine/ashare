import { ChevronDown, Pin } from "../shared/Icons";
import { markAttention } from "./activity";
import { useGlobal } from "./GlobalContext";
import type { AppModule } from "./registry";

interface WindowFrameProps {
  modules: AppModule[];
  activeModule: AppModule;
  onSelect: (id: string) => void;
  onClose: () => void;
  onMore?:()=>void;
  attached?:boolean;
  attachedAlwaysVisible?:boolean;
  onAttachedVisibility?:()=>void;
}

export default function WindowFrame({
  modules,
  activeModule,
  onSelect,
  onClose,
  onMore,
  attached=false,attachedAlwaysVisible=false,onAttachedVisibility,
}: WindowFrameProps) {
  const { language, setLanguage, alwaysOnTop, toggleAlwaysOnTop } = useGlobal();
  const ActivePanel = activeModule.Panel;

  return (
    <main
      className="app-card"
      style={{width:activeModule.cardSize.width,height:activeModule.cardSize.height}}
      // Moving inside an open card counts as attention, so providers stay on
      // their fast cadence while it is being read. markAttention is throttled.
      onPointerMove={markAttention}
    >
      <header
        className="app-header"

      >
        <nav
          className="module-tabs"
          onMouseDown={(event) => event.stopPropagation()}
        >
          {modules.map((module) => {
            const ModuleIcon = module.icon;
            return (
              <button
                key={module.id}
                className={`module-tab ${module.id === activeModule.id ? "active" : ""}`}
                onClick={() => onSelect(module.id)}
                title={module.displayName(language)}
                aria-label={module.displayName(language)}
              >
                <ModuleIcon />
              </button>
            );
          })}
        </nav>
        <div
          className="app-actions"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button data-no-window-drag onClick={onMore} aria-label={language==="zh"?"更多":"More"} title={language==="zh"?"更多":"More"}>⋯</button>
          <span className="language-switch">
            <button
              className={language === "zh" ? "active" : ""}
              onClick={() => setLanguage("zh")}
            >
              中
            </button>
            <button
              className={language === "en" ? "active" : ""}
              onClick={() => setLanguage("en")}
            >
              EN
            </button>
          </span>
          <button
            className={(attached?attachedAlwaysVisible:alwaysOnTop) ? "active" : ""}
            onClick={() => attached?onAttachedVisibility?.():void toggleAlwaysOnTop()}
            title={attached?(language==="zh"?"始终显示（绑定窗口）":"Always visible (attached window)"):(language === "zh" ? "置顶" : "Pin")}
            aria-pressed={attached?attachedAlwaysVisible:alwaysOnTop}
          >
            <Pin />
          </button>
          <button
            onClick={onClose}
            title={language === "zh" ? "收起" : "Collapse"}
          >
            <ChevronDown />
          </button>
        </div>
      </header>

      <div className="app-panel">
        <ActivePanel />
      </div>
    </main>
  );
}
