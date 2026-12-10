import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { QuoteAdmin } from "./sections/QuoteAdmin";
import "./index.css";

const path = window.location.pathname.replace(/\/+$/, "") || "/";
const Root = path === "/generatequotationsinvoices" ? QuoteAdmin : App;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
