import type {
  BusinessProfile,
  BusinessSetupStatus,
  BusinessType,
  SuggestedCategory,
} from '../types/domain.js';

export const BUSINESS_TYPES = [
  'hortifruti',
  'meals',
  'pizzas',
  'snacks',
  'cakes',
  'grocery',
  'cleaning',
  'apparel',
  'mixed',
  'other',
] as const satisfies readonly BusinessType[];

const SUGGESTIONS: Record<BusinessType, readonly SuggestedCategory[]> = {
  hortifruti: [
    { id: 'hortifruti.frutas', label: 'Frutas' },
    { id: 'hortifruti.verduras', label: 'Verduras' },
    { id: 'hortifruti.legumes', label: 'Legumes' },
    { id: 'hortifruti.temperos', label: 'Temperos' },
    { id: 'hortifruti.ovos', label: 'Ovos' },
  ],
  meals: [
    { id: 'marmitas.tradicionais', label: 'Tradicionais' },
    { id: 'marmitas.fitness', label: 'Fitness' },
    { id: 'marmitas.vegetarianas', label: 'Vegetarianas' },
    { id: 'marmitas.sobremesas', label: 'Sobremesas' },
    { id: 'marmitas.bebidas', label: 'Bebidas' },
  ],
  pizzas: [
    { id: 'pizzas.salgadas', label: 'Salgadas' },
    { id: 'pizzas.doces', label: 'Doces' },
    { id: 'pizzas.especiais', label: 'Especiais' },
    { id: 'pizzas.bebidas', label: 'Bebidas' },
  ],
  snacks: [
    { id: 'lanches.hamburgueres', label: 'Hambúrgueres' },
    { id: 'lanches.cachorros', label: 'Cachorros-quentes' },
    { id: 'lanches.sanduiches', label: 'Sanduíches' },
    { id: 'lanches.salgados', label: 'Salgados' },
    { id: 'lanches.acompanhamentos', label: 'Acompanhamentos' },
  ],
  cakes: [
    { id: 'bolos.classicos', label: 'Clássicos' },
    { id: 'bolos.frutas', label: 'Frutas' },
    { id: 'bolos.especiais', label: 'Especiais' },
  ],
  grocery: [
    { id: 'mercearia.arroz-feijao', label: 'Arroz e feijão' },
    { id: 'mercearia.oleos', label: 'Óleos e gorduras' },
    { id: 'mercearia.massas', label: 'Massas' },
    { id: 'mercearia.higiene', label: 'Higiene' },
    { id: 'mercearia.cestas', label: 'Cestas básicas' },
  ],
  cleaning: [
    { id: 'limpeza.roupas', label: 'Roupas' },
    { id: 'limpeza.casa', label: 'Casa' },
    { id: 'limpeza.loucas', label: 'Louças' },
    { id: 'limpeza.desinfetantes', label: 'Desinfetantes' },
  ],
  apparel: [
    { id: 'roupas.femininas', label: 'Roupas femininas' },
    { id: 'roupas.masculinas', label: 'Roupas masculinas' },
    { id: 'roupas.infantis', label: 'Roupas infantis' },
    { id: 'roupas.calcados', label: 'Calçados' },
    { id: 'roupas.acessorios', label: 'Acessórios' },
  ],
  mixed: [
    { id: 'mista.hortifruti', label: 'Hortifruti' },
    { id: 'mista.mercearia', label: 'Mercearia' },
    { id: 'mista.limpeza', label: 'Limpeza' },
    { id: 'mista.outros', label: 'Outros' },
  ],
  other: [{ id: 'outro.geral', label: 'Geral' }],
};

export function isBusinessType(value: unknown): value is BusinessType {
  return (
    typeof value === 'string' &&
    (BUSINESS_TYPES as readonly string[]).includes(value)
  );
}

export function suggestionsFor(type: BusinessType): SuggestedCategory[] {
  return SUGGESTIONS[type].map((item) => ({ ...item }));
}

function isSetupStatus(value: unknown): value is BusinessSetupStatus {
  return value === 'pending' || value === 'configured';
}

/**
 * A missing setup status is a business created before this step existed.
 * An empty type alone is not enough: new accounts write `pending` explicitly.
 * Catalog, sales, stock and receipts are left untouched.
 */
export function normalizeBusinessProfile(
  raw: Partial<BusinessProfile> & { userId: string },
): BusinessProfile {
  const updatedAt = raw.updatedAt ?? new Date().toISOString();
  const base = {
    userId: raw.userId,
    pixKeyType: raw.pixKeyType,
    pixKey: raw.pixKey,
    receiverName: raw.receiverName,
    updatedAt,
  };

  if (raw.setupStatus === 'pending') {
    return {
      ...base,
      setupStatus: 'pending',
      suggestedCategories: [],
    };
  }

  if (raw.setupStatus === 'configured') {
    const businessType = isBusinessType(raw.businessType)
      ? raw.businessType
      : 'hortifruti';
    return {
      ...base,
      businessType,
      setupStatus: 'configured',
      suggestedCategories: suggestionsFor(businessType),
    };
  }

  return {
    ...base,
    businessType: 'hortifruti',
    setupStatus: 'configured',
    suggestedCategories: suggestionsFor('hortifruti'),
  };
}

export function profileNeedsSetupMigration(
  raw: Partial<BusinessProfile>,
  normalized: BusinessProfile,
): boolean {
  if (!isSetupStatus(raw.setupStatus)) return true;
  if (raw.setupStatus !== normalized.setupStatus) return true;
  if ((raw.businessType ?? undefined) !== normalized.businessType) return true;
  const current = raw.suggestedCategories ?? [];
  const next = normalized.suggestedCategories ?? [];
  if (current.length !== next.length) return true;
  return current.some(
    (item, index) =>
      item.id !== next[index]?.id || item.label !== next[index]?.label,
  );
}

/** Replaces the type and its category suggestions. A repeat keeps the same ids. */
export function configureBusinessProfile(
  current: BusinessProfile,
  businessType: BusinessType,
  updatedAt = new Date().toISOString(),
): BusinessProfile {
  return {
    ...current,
    businessType,
    setupStatus: 'configured',
    suggestedCategories: suggestionsFor(businessType),
    updatedAt,
  };
}
