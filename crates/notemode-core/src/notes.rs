//! Notes index operations (the old `NoteService`, minus the disk). Callers persist the index after
//! each change.

use crate::models::{NoteFolderState, NoteState, NotesIndex};

impl NotesIndex {
    pub fn note(&self, id: &str) -> Option<&NoteState> {
        self.notes.iter().find(|n| n.id == id)
    }

    pub fn create_note(&mut self, id: &str, title: &str, syntax_name: Option<String>, now: &str) {
        if self.note(id).is_some() {
            return;
        }
        self.notes.push(NoteState {
            id: id.to_string(),
            title: title.to_string(),
            folder_id: None,
            created_at: Some(now.to_string()),
            last_modified: Some(now.to_string()),
            syntax_name,
        });
    }

    pub fn update_note(&mut self, id: &str, title: &str, syntax_name: Option<String>, now: &str) {
        if let Some(n) = self.notes.iter_mut().find(|n| n.id == id) {
            n.title = title.to_string();
            n.syntax_name = syntax_name;
            n.last_modified = Some(now.to_string());
        }
    }

    pub fn delete_note(&mut self, id: &str) {
        self.notes.retain(|n| n.id != id);
    }

    pub fn move_note(&mut self, id: &str, folder_id: Option<String>) {
        if let Some(n) = self.notes.iter_mut().find(|n| n.id == id) {
            n.folder_id = folder_id;
        }
    }

    pub fn create_folder(&mut self, id: &str, name: &str, parent_id: Option<String>) {
        let order = self.folders.len() as i32;
        self.folders.push(NoteFolderState { id: id.to_string(), name: name.to_string(), parent_id, order });
    }

    pub fn rename_folder(&mut self, id: &str, name: &str) {
        if let Some(f) = self.folders.iter_mut().find(|f| f.id == id) {
            f.name = name.to_string();
        }
    }

    /// Deletes the folder, its subfolders and every note in them; returns the deleted note ids so
    /// the caller can close their tabs and delete their content.
    pub fn delete_folder(&mut self, id: &str) -> Vec<String> {
        let mut folders = vec![id.to_string()];
        let mut i = 0;
        while i < folders.len() {
            let parent = folders[i].clone();
            folders.extend(self.folders.iter().filter(|f| f.parent_id.as_deref() == Some(&parent)).map(|f| f.id.clone()));
            i += 1;
        }
        let deleted: Vec<String> = self
            .notes
            .iter()
            .filter(|n| n.folder_id.as_ref().is_some_and(|f| folders.contains(f)))
            .map(|n| n.id.clone())
            .collect();
        self.notes.retain(|n| !deleted.contains(&n.id));
        self.folders.retain(|f| !folders.contains(&f.id));
        deleted
    }

    /// Moves a folder under another (or to the root). Refused when it would create a cycle.
    pub fn move_folder(&mut self, id: &str, new_parent: Option<String>) -> bool {
        if let Some(p) = &new_parent {
            if self.is_descendant_or_self(p, id) {
                return false;
            }
        }
        match self.folders.iter_mut().find(|f| f.id == id) {
            Some(f) => {
                f.parent_id = new_parent;
                true
            }
            None => false,
        }
    }

    /// True when `candidate` is `ancestor` or sits somewhere below it.
    fn is_descendant_or_self(&self, candidate: &str, ancestor: &str) -> bool {
        let mut current = Some(candidate.to_string());
        let mut guard = 0;
        while let Some(id) = current {
            if id == ancestor {
                return true;
            }
            guard += 1;
            if guard > self.folders.len() + 1 {
                return false; // already-broken index with a cycle
            }
            current = self.folders.iter().find(|f| f.id == id).and_then(|f| f.parent_id.clone());
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> NotesIndex {
        let mut n = NotesIndex::default();
        n.create_folder("a", "A", None);
        n.create_folder("b", "B", Some("a".into()));
        n.create_folder("c", "C", None);
        n.create_note("n1", "one", None, "t");
        n.create_note("n2", "two", None, "t");
        n.create_note("n3", "three", None, "t");
        n.move_note("n1", Some("a".into()));
        n.move_note("n2", Some("b".into()));
        n.move_note("n3", Some("c".into()));
        n
    }

    #[test]
    fn delete_folder_removes_subtree_and_notes() {
        let mut n = sample();
        let mut deleted = n.delete_folder("a");
        deleted.sort();
        assert_eq!(deleted, vec!["n1", "n2"]);
        assert_eq!(n.folders.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), vec!["c"]);
        assert_eq!(n.notes.len(), 1);
    }

    #[test]
    fn move_folder_refuses_cycles() {
        let mut n = sample();
        assert!(!n.move_folder("a", Some("b".into())), "into its own child");
        assert!(!n.move_folder("a", Some("a".into())), "into itself");
        assert!(n.move_folder("c", Some("b".into())));
        assert!(n.move_folder("b", None));
    }

    #[test]
    fn create_note_is_idempotent_and_update_touches_timestamp() {
        let mut n = NotesIndex::default();
        n.create_note("x", "first", None, "t1");
        n.create_note("x", "again", None, "t1");
        assert_eq!(n.notes.len(), 1);
        n.update_note("x", "renamed", Some("MarkDown".into()), "t2");
        let note = n.note("x").unwrap();
        assert_eq!((note.title.as_str(), note.last_modified.as_deref()), ("renamed", Some("t2")));
    }
}
