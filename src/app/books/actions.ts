"use server";

import { addTally, removeTally, type CountResult } from "@/lib/books/server";

export async function countBook(id: string, year: number): Promise<CountResult> {
  return addTally(id, year);
}

export async function undoBook(id: string, year: number): Promise<CountResult> {
  return removeTally(id, year);
}
