import { createTheme, ThemeOptions } from '@mui/material';
const shared: ThemeOptions = {
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Inter", "Segoe UI", sans-serif',
    button: { textTransform: 'none', fontWeight: 600 },
    h1: { fontWeight: 700 },
    h2: { fontWeight: 700 },
    h5: { fontWeight: 600 }
  },
  zIndex: { snackbar: 100000 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { padding: '10px 18px' } }
    },
    MuiCard: {
      styleOverrides: {
        root: {
          boxShadow: 'none',
          border: '1px solid',
          borderColor: 'var(--line)'
        }
      }
    },
    MuiOutlinedInput: {
      styleOverrides: { root: { backgroundColor: 'var(--surface)' } }
    },
    MuiCssBaseline: { styleOverrides: { body: { margin: 0 } } }
  }
};
export const lightTheme = createTheme({
  ...shared,
  palette: {
    primary: { main: '#7638db' },
    secondary: { main: '#007f99' },
    background: {
      default: '#ffffff',
      paper: '#ffffff',
      hover: '#f5f1fc',
      lightSecondary: '#f4efff',
      darkSecondary: '#7638db'
    },
    text: { primary: '#242136', secondary: '#686477' },
    divider: '#e9e6ef'
  }
});
export const darkTheme = createTheme({
  ...shared,
  palette: {
    mode: 'dark',
    primary: { main: '#c8a8ff' },
    secondary: { main: '#7bdfed' },
    background: {
      default: '#14121d',
      paper: '#201c2d',
      hover: '#302840',
      lightSecondary: '#2a223b',
      darkSecondary: '#5d4192'
    },
    text: { primary: '#f5f1ff', secondary: '#b6aec8' },
    divider: '#393047'
  }
});
