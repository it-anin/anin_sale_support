import { AnimatedLogoText } from './AnimatedLogo';
import { PageNavRow, type NavHandlers } from './pageAccess';

// โครงชั่วคราวของหน้า Promotion (WP4) — ตาราง/พรีวิว/ปริ้นมาใน WP5
export function PromotionPage({ handlers }: { handlers: NavHandlers }) {
  return (
    <div className="app-container">
      <div className="hero-header">
        <div className="hero-content">
          <h1 className="logo-premium"><AnimatedLogoText text="PROMOTION" /></h1>
          <PageNavRow current="promotion" handlers={handlers} />
        </div>
      </div>
      <div className="container">
        <p>หน้าโปรโมชั่นกำลังพัฒนา</p>
      </div>
    </div>
  );
}
