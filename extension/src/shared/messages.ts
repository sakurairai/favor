export type OpenFocusArticleMessage = {
  type: "OPEN_FOCUS_ARTICLE";
  payload: {
    url: string;
    slug: string;
    noteId: string;
  };
};

export type GetFocusModeMessage = {
  type: "GET_FOCUS_MODE";
};

export type GetFocusModeResponse = {
  enabled: boolean;
  slug?: string;
  noteId?: string;
};

export type OpenUrlMessage = {
  type: "OPEN_URL";
  payload: {
    url: string;
  };
};

export type CreatorsUpdatedMessage = {
  type: "CREATORS_UPDATED";
};

export type OpenOverlayMessage = {
  type: "OPEN_OVERLAY";
  payload: {
    slug: string;
  };
};

export type CloseOverlayMessage = {
  type: "CLOSE_OVERLAY";
};

export type ExtensionMessage =
  | OpenFocusArticleMessage
  | GetFocusModeMessage
  | OpenUrlMessage
  | CreatorsUpdatedMessage
  | OpenOverlayMessage
  | CloseOverlayMessage;
