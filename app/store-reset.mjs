// Executed only in a single D1 batch after owner/phrase/count validation.
// The guards are restored before commit; a failed batch rolls everything back.
export function storeResetStatements(key, expected) {
  return [
    {sql:"UPDATE requests SET hash= CASE WHEN (SELECT COUNT(*) FROM members WHERE space='live')=? AND (SELECT COUNT(*) FROM ledger WHERE space='live')=? AND (SELECT COUNT(*) FROM audit WHERE space='live')=? THEN hash ELSE NULL END WHERE id=?",args:[expected.members,expected.ledger,expected.audit,key]},
    {sql:'DROP TRIGGER ledger_no_delete',args:[]},
    {sql:'DROP TRIGGER audit_no_delete',args:[]},
    {sql:"DELETE FROM ledger WHERE space='live'",args:[]},
    {sql:"DELETE FROM audit WHERE space='live'",args:[]},
    {sql:"DELETE FROM nfc_jobs",args:[]},
    {sql:"DELETE FROM nfc_events",args:[]},
    {sql:"DELETE FROM members WHERE space='live'",args:[]},
    {sql:"CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'append_only_history'); END",args:[]},
    {sql:"CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'append_only_history'); END",args:[]},
  ];
}
