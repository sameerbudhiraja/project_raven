export const getCurrentUser = (_req, res) => {
  res.json(res.locals.principal);
};
