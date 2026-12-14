export type Interlocutor = 'godirect' | 'customers' | 'owners' | 'concierges';
const COPY = {
 fr: ['Interlocuteur', 'Tous les interlocuteurs', 'Équipe GoDirect', 'Clients', 'Propriétaires', 'Concierges', 'Client', 'Propriétaire', 'Concierge', 'À', 'Cette conversation est visible par le propriétaire et le concierge désigné.', 'Bien', 'Tous les biens'],
 en: ['Conversation with', 'All contacts', 'GoDirect team', 'Customers', 'Owners', 'Concierges', 'Customer', 'Owner', 'Concierge', 'To', 'This conversation is visible to the owner and selected concierge.', 'Asset', 'All assets'],
 es: ['Interlocutor', 'Todos los contactos', 'Equipo GoDirect', 'Clientes', 'Propietarios', 'Conserjes', 'Cliente', 'Propietario', 'Conserje', 'Para', 'Esta conversación es visible para el propietario y el conserje seleccionado.', 'Bien', 'Todos los bienes'],
 it: ['Interlocutore', 'Tutti i contatti', 'Team GoDirect', 'Clienti', 'Proprietari', 'Concierge', 'Cliente', 'Proprietario', 'Concierge', 'A', 'La conversazione è visibile al proprietario e al concierge selezionato.', 'Bene', 'Tutti i beni'],
 de: ['Gesprächspartner', 'Alle Kontakte', 'GoDirect-Team', 'Kunden', 'Eigentümer', 'Concierges', 'Kunde', 'Eigentümer', 'Concierge', 'An', 'Dieses Gespräch sehen der Eigentümer und der ausgewählte Concierge.', 'Objekt', 'Alle Objekte'],
 nl: ['Gesprekspartner', 'Alle contacten', 'GoDirect-team', 'Klanten', 'Eigenaren', 'Conciërges', 'Klant', 'Eigenaar', 'Conciërge', 'Aan', 'Dit gesprek is zichtbaar voor de eigenaar en de geselecteerde conciërge.', 'Object', 'Alle objecten'],
 ru: ['Собеседник', 'Все контакты', 'Команда GoDirect', 'Клиенты', 'Владельцы', 'Консьержи', 'Клиент', 'Владелец', 'Консьерж', 'Кому', 'Переписку видят владелец и выбранный консьерж.', 'Объект', 'Все объекты']
};
export function interlocutorText(lang: string, index: number): string {
 return (COPY[lang as keyof typeof COPY] || COPY.en)[index];
}
export function interlocutor(thread: any, uid: string, admin = false): Interlocutor {
 if(thread.kind==='gd_support')return admin?thread.recipientGroup:'godirect';
 if (thread.kind === 'concierge_admin') return thread.recipientId === uid && !admin ? 'godirect' : 'concierges';
 if (thread.kind === 'concierge') return thread.ownerId === uid ? 'concierges' : 'owners';
 if (thread.audience === 'management') return admin && thread.ownerId !== uid ? 'owners' : 'godirect';
 if (thread.customerId !== uid) return 'customers';
 return thread.kind === 'asset' && thread.recipientRole === 'concierge' ? 'concierges' : 'owners';
}
export function recipientLabel(thread: any, uid: string, lang: string, admin = false): string {
 const text = (index: number) => interlocutorText(lang, index);
 const group = interlocutor(thread, uid, admin);
 if (group === 'godirect') {
  return [text(2), thread.kind !== 'concierge_admin' && thread.ownerId !== uid ? thread.ownerName : ''].filter(Boolean).join(' · ');
 }
 if (group === 'customers') return [text(6), thread.title].filter(Boolean).join(' · ');
 if (group === 'owners') return [text(7), thread.ownerName || thread.recipientName].filter(Boolean).join(' · ');
 return [text(8), thread.recipientName].filter(Boolean).join(' · ');
}
