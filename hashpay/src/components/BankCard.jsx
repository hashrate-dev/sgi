import { BRAND_LABEL } from '../format.js';

const BrandMark = ({ brand }) => {
  if (brand === 'mastercard')
    return (
      <svg width="46" height="28" viewBox="0 0 46 28" aria-label="Mastercard">
        <circle cx="16" cy="14" r="13" fill="#EB001B" />
        <circle cx="30" cy="14" r="13" fill="#F79E1B" fillOpacity=".9" />
      </svg>
    );
  return <span className={'brand-mark ' + brand}>{brand === 'other' ? 'CARD' : BRAND_LABEL[brand]}</span>;
};

// number: string ya enmascarado para mostrar
export default function BankCard({ brand = 'other', number, holder, exp, cvv, flipped, badge, dim }) {
  return (
    <div className={'bank-card3d' + (flipped ? ' flipped' : '') + (dim ? ' dim' : '')}>
      <div className={'bank-card face front ' + brand}>
        <div className="row between">
          <div className="row" style={{ gap: 10 }}>
            <div className="chip" />
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M8.5 7a7 7 0 0 1 0 10M12 4.5a11 11 0 0 1 0 15M5 9.5a3.5 3.5 0 0 1 0 5" />
            </svg>
          </div>
          {badge}
        </div>
        <div className="pan">{number}</div>
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div style={{ minWidth: 0 }}>
            <div className="card-lbl">Titular</div>
            <div className="card-val ellipsis">{holder || 'NOMBRE APELLIDO'}</div>
          </div>
          <div>
            <div className="card-lbl">Vence</div>
            <div className="card-val num">{exp || 'MM/AA'}</div>
          </div>
          <BrandMark brand={brand} />
        </div>
      </div>
      <div className={'bank-card face back ' + brand}>
        <div className="mag" />
        <div className="row" style={{ justifyContent: 'flex-end', gap: 10 }}>
          <div className="sig" />
          <div className="cvv-box num">{cvv ? '•'.repeat(cvv.length) : '•••'}</div>
        </div>
        <div className="card-lbl" style={{ textAlign: 'right' }}>El CVV no se guarda</div>
      </div>
    </div>
  );
}
