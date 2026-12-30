// The conversation that the greeting starts
export const FIRST_TITLE = "Pierwsza rozmowa";
export const greetingFor = (name: string | null): string => `Cześć${name ? `, ${name}` : ""}. Co ostatnio najbardziej Cię męczy?`;
