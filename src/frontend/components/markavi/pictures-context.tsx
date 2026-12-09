"use client";

import { createContext, useContext } from "react";

/**
 * Whether report parts may load pictures from outside pages (link preview
 * pictures, competitor logos). Off on a shared report: those routes need an
 * account, and an anonymous visitor must not make the server fetch pages.
 */
const PicturesContext = createContext(true);

export const PicturesAllowed = PicturesContext.Provider;
export const usePicturesAllowed = () => useContext(PicturesContext);
