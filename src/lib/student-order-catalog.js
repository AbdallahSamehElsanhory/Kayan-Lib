export function filterExternalBooks(books, selection) {
  return (books || []).filter(book =>
    book.booklet_kind === 'EXTERNAL'
    && book.owner_teacher_id == null
    && book.educational_stage === selection.educationalStage
    && book.grade_year === selection.gradeYear
    && book.subject_name === selection.subjectName
  );
}

export function resetBookletForTeacher(row, teacherId) {
  return { ...row, teacherId, educationalStage: '', gradeYear: '', bookId: '' };
}

export function resetBookletForGrade(row, gradeValue) {
  const [educationalStage = '', gradeYear = ''] = String(gradeValue || '').split('|');
  return { ...row, educationalStage, gradeYear, bookId: '' };
}

export function studentOrderItemPayload(row) {
  return {
    bookId: row.bookId,
    itemType: row.category === 'EXTERNAL' ? 'EXTERNAL_BOOK' : 'TEACHER_BOOKLET',
    quantity: row.quantity,
    educationalStage: row.educationalStage,
    gradeYear: row.gradeYear,
    ...(row.category === 'EXTERNAL'
      ? { subjectName: row.subjectName, orientation: row.orientation }
      : { teacherId: row.teacherId }),
  };
}
