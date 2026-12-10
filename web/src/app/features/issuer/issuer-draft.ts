// TO BE CHANGED: according to actual existing categories issued by the SOURCE org
export const ISSUE_TYPES = [
    'Certificate of Recognition', 
    'Bachelor of Science',
    'Master of Science', 
    'Doctor of Philosophy', 
    'Certificate of Participation', 
];  

const DRAFT_KEY = 'sourcify.draft.v1';

export interface IssueDraft {
    name: string;
    type: string;
    email: string;
    did: string;
    program: string;
    awardDate: string;
    expiry: string;
  }
  
  export function defaultDraft(): IssueDraft {
    return {
      name: '',
      type: ISSUE_TYPES[0],
      email: '',
      did: '',
      program: '',
      awardDate: new Date().toISOString().slice(0, 10),
      expiry: '',
    };
  }
  
  export function loadDraft(): IssueDraft {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<IssueDraft> | null;
      return { ...defaultDraft(), ...saved };
    } catch {
      return defaultDraft(); // fallbacks to a default draft, if corrupted
    }
  }
  
  export function saveDraft(draft: IssueDraft): void {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}