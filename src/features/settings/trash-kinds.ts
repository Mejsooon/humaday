// How each kind of thing leaves the trash
import { deleteProductForever, restoreProduct } from "@/features/food/product-actions";
import { deleteRecipeForever, restoreRecipe } from "@/features/food/recipe-actions";
import { deleteBookForever, restoreBook } from "@/features/learn/book-actions";
import { deleteCourseForever, restoreCourse } from "@/features/learn/course-actions";
import { deletePageForever, deleteRowForever, restorePage, restoreRow } from "@/features/pages/actions";
import { deleteDatabaseForever, restoreDatabase } from "@/features/pages/doc-actions";
import { deleteProjectForever, restoreProject } from "@/features/projects/project-actions";
import { deleteTaskForever, restoreTask } from "@/features/projects/task-actions";
import { deleteBookingForever, deletePointForever, deleteTripForever, restoreBooking, restorePoint, restoreTrip } from "@/features/travel/actions";
import { deleteTransactionForever, deleteTrashItem, restoreTransaction, restoreTrashItem } from "./trash-actions";
import type { TrashKind } from "./trash-model";

export type TrashOutcome = { ok: true } | { ok: false; message: string };
export type TrashAction = (id: string) => Promise<TrashOutcome>;

const row = { restore: (id: string) => restoreRow(id), remove: deleteRowForever };

export const TRASH_ACTIONS: Record<TrashKind, { restore: TrashAction; remove: TrashAction }> = {
  page: { restore: (id) => restorePage(id, true), remove: deletePageForever },
  database: { restore: restoreDatabase, remove: deleteDatabaseForever },
  row,
  password: row,
  subscription: row,
  book: { restore: restoreBook, remove: deleteBookForever },
  course: { restore: restoreCourse, remove: deleteCourseForever },
  project: { restore: restoreProject, remove: deleteProjectForever },
  task: { restore: restoreTask, remove: deleteTaskForever },
  trip: { restore: restoreTrip, remove: deleteTripForever },
  point: { restore: restorePoint, remove: deletePointForever },
  booking: { restore: restoreBooking, remove: deleteBookingForever },
  recipe: { restore: restoreRecipe, remove: deleteRecipeForever },
  product: { restore: restoreProduct, remove: deleteProductForever },
  habit: { restore: restoreTrashItem, remove: deleteTrashItem },
  block: { restore: restoreTrashItem, remove: deleteTrashItem },
  transaction: { restore: restoreTransaction, remove: deleteTransactionForever },
};
