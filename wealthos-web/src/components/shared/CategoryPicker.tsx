import { useState, useMemo } from 'react';
import { getCategoryDisplayName, getCategoryEmoji, type Category, type TxnType } from '../../types';
import { Search, X, Check, ChevronDown, Sparkles } from 'lucide-react';

interface CategoryPickerProps {
  type: TxnType;
  value: string;
  onChange: (categoryId: string) => void;
  categories: Category[];
}

export function CategoryPicker({ type, value, onChange, categories }: CategoryPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');

  const availableCategories = useMemo(() => {
    const list = categories.filter(c => c.kind === type && !c.archived);
    const seen = new Set<string>();
    return list.filter(c => {
      if (c.id === 'cat_salary' && list.some(o => o.id === 'cat_income_0')) return false;
      const label = getCategoryDisplayName(c.id, categories).trim();
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [categories, type]);

  const quickPillIds = useMemo(() => {
    if (type === 'INCOME') {
      return ['cat_income_0', 'cat_income_1', 'cat_income_2', 'cat_income_3'];
    }
    return [
      'cat_bills_rent',
      'cat_food_groceries',
      'cat_transport_fuel',
      'cat_food_restaurant',
      'cat_bills_electricity',
      'cat_investment',
      'cat_bills_subscriptions',
      'cat_shopping',
      'cat_loan_emi',
      'cat_health',
    ];
  }, [type]);

  const quickPillCategories = useMemo(() => {
    return quickPillIds
      .map(id => availableCategories.find(c => c.id === id))
      .filter((c): c is Category => Boolean(c));
  }, [quickPillIds, availableCategories]);

  const filteredModalCategories = useMemo(() => {
    if (!search.trim()) return availableCategories;
    const q = search.toLowerCase();
    return availableCategories.filter(c => {
      const name = getCategoryDisplayName(c.id, categories).toLowerCase();
      return name.includes(q) || c.id.toLowerCase().includes(q);
    });
  }, [availableCategories, search, categories]);

  const selectedLabel = value ? getCategoryDisplayName(value, categories) : '';
  const selectedEmoji = value ? getCategoryEmoji(value, categories) : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Quick Select Pills */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 7, fontSize: '0.76rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
          <Sparkles size={13} style={{ color: 'var(--accent-primary)' }} />
          <span>Quick Select</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {quickPillCategories.map(cat => {
            const isSelected = value === cat.id;
            const label = getCategoryDisplayName(cat.id, categories);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onChange(cat.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 11px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '0.8rem',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  border: isSelected ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
                  background: isSelected ? 'var(--accent-primary-dim)' : 'var(--bg-secondary)',
                  color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>{label}</span>
                {isSelected && <Check size={12} style={{ color: 'var(--accent-primary)' }} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Box / Browse Button */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            border: value ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
            background: value ? 'var(--accent-primary-dim)' : 'var(--bg-inset)',
            color: value ? 'var(--text-primary)' : 'var(--text-tertiary)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {value ? (
              <>
                <span style={{ fontSize: '1.2rem', lineHeight: 1 }}>{selectedEmoji}</span>
                <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {selectedLabel}
                </span>
              </>
            ) : (
              <span style={{ fontSize: '0.86rem' }}>Browse all categories...</span>
            )}
          </div>
          <ChevronDown size={16} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
        </button>

        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Clear category"
            aria-label="Clear category"
            className="btn btn-secondary btn-sm"
            style={{ padding: '0 10px', height: 42 }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Visual Category Grid Modal */}
      {isOpen && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setIsOpen(false)}>
          <div
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-label="Choose category"
            style={{ maxWidth: 620, maxHeight: '85vh', display: 'flex', flexDirection: 'column', gap: 16 }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
                  Choose {type === 'INCOME' ? 'Income' : 'Expense'} Category
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                  Click any category to select
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="icon-pill-btn"
                aria-label="Close category picker"
                style={{ width: 34, height: 34, minWidth: 34, padding: 0 }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ position: 'relative' }}>
              <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search category (food, fuel, rent, salary)..."
                autoFocus
                style={{ paddingLeft: 38, paddingRight: 36 }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div style={{ overflowY: 'auto', maxHeight: '55vh', paddingRight: 4, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 10 }}>
              {filteredModalCategories.map(cat => {
                const isSelected = value === cat.id;
                const displayName = getCategoryDisplayName(cat.id, categories);
                const emoji = getCategoryEmoji(cat.id, categories);
                const cleanName = displayName.replace(/^\p{Extended_Pictographic}\s*/u, '');

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      onChange(cat.id);
                      setIsOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      border: isSelected ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      background: isSelected ? 'var(--accent-primary-dim)' : 'var(--bg-secondary)',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontSize: '1.5rem', lineHeight: 1 }}>{emoji}</span>
                      {isSelected && (
                        <div style={{ width: 18, height: 18, borderRadius: '50%', background: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Check size={12} color="#FFFFFF" strokeWidth={3} />
                        </div>
                      )}
                    </div>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.25 }}>
                      {cleanName}
                    </span>
                    {cat.need_want && (
                      <span style={{ fontSize: '0.68rem', color: 'var(--text-tertiary)', marginTop: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {cat.need_want}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {filteredModalCategories.length === 0 && (
              <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--text-tertiary)', fontSize: '0.88rem' }}>
                No categories matching "{search}"
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
