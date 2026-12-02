// Einstellungen für das PUR Portal.
// Nach dem Anlegen des Supabase-Projekts hier die beiden Werte eintragen
// (Supabase › Project Settings › API: "Project URL" und "anon public" Key).
// Solange supabaseUrl leer ist, läuft die Seite im Demo-Modus (Daten nur auf diesem Gerät).
window.PUR_CONFIG = {
  supabaseUrl: 'https://nsdfkentklhkcyymqgzs.supabase.co',
  supabaseAnonKey: 'sb_publishable_5ysiuj-f4HedF0CLiIqZpw_7cbj1Lbj',

  // Verschlüsselte Daten der Desktop-App "PUR Arbeitsplaner" (liegt im selben GitHub-Repo eine Ebene höher)
  planerDatenUrl: '../daten.enc.json'
};
