import React, { Fragment, useEffect, useState } from 'react'
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom'
import { routes } from './routes'
import { useDispatch, useSelector } from 'react-redux'
import * as UserService from './services/UserService'
import { isJsonString } from './utils'
import { jwtDecode } from "jwt-decode";
import { resetUser, updateUser } from './redux/slice/userSlice'
import LoadingComponent from './components/LoadingComponent/LoadingComponent'
import DefaultComponent from './components/DefaultComponent/DefaultComponent'
import { message } from 'antd'
import { fetchCart } from './redux/slice/orderSlice'
import { useSystemSetting } from './context/SystemSettingContext'



function App() {

  const dispatch = useDispatch()
  const user = useSelector((state) => state.user)
  const { setting } = useSystemSetting()
  const [isLoading, setIsLoading] = useState(false)

  // Áp dụng SEO: cập nhật document.title và meta description từ cài đặt hệ thống
  useEffect(() => {
    if (setting?.metaTitle) {
      document.title = setting.metaTitle;
    }
    if (setting?.metaDescription) {
      let metaDesc = document.querySelector('meta[name="description"]');
      if (!metaDesc) {
        metaDesc = document.createElement('meta');
        metaDesc.setAttribute('name', 'description');
        document.head.appendChild(metaDesc);
      }
      metaDesc.setAttribute('content', setting.metaDescription);
    }
  }, [setting?.metaTitle, setting?.metaDescription]);


  useEffect(() => {
    localStorage.removeItem('refresh_token')
    setIsLoading(true)
    const { storageData, decoded } = handleDecoded()
    if (decoded?.id) {
      handleGetDetailUser(storageData)
      dispatch(fetchCart(decoded?.id))
    }
    setIsLoading(false)

  }, [])

  const handleGetDetailUser = async (token) => {
    const res = await UserService.getDetailUser(token);
    dispatch(updateUser({ ...res?.data, access_token: token }));
    setIsLoading(false)
  };


  const handleDecoded = () => {
    let storageData = localStorage.getItem('access_token');
    let decoded = {};

    try {
      if (storageData && storageData !== 'undefined' && isJsonString(storageData)) {
        const parsed = JSON.parse(storageData);
        decoded = jwtDecode(parsed);
        return { decoded, storageData: parsed };
      }
    } catch (error) {
      console.error("Lỗi parse access_token:", error);
    }

    return { decoded: {}, storageData: null };
  };


  UserService.axiosJWT.interceptors.request.use(async (config) => {
    const { decoded, storageData } = handleDecoded()
    const now = Date.now() / 1000

    if (storageData && (!decoded?.exp || decoded.exp <= now)) {
      const data = await UserService.refreshToken()
      if (data?.status !== 'OK' || !data?.access_token) {
        dispatch(resetUser())
        throw new Error(data?.message || 'Token refresh failed')
      }

      localStorage.setItem('access_token', JSON.stringify(data.access_token))
      config.headers = config.headers || {}
      config.headers['token'] = `Bearer ${data.access_token}`
      dispatch(updateUser({ ...user, access_token: data.access_token }))
    }

    return config
  }, (err) => {
    return Promise.reject(err)
  })




  UserService.axiosJWT.interceptors.response.use(
    response => response,
    async error => {
      const originalRequest = error.config

      const isTokenError = error.response?.data?.message === "Invalid token" || 
                           error.response?.data?.message === "Token required!" || 
                           error.response?.data?.message === "The authentication";

      if ((error.response?.status === 401 || (error.response?.status === 403 && isTokenError) || (error.response?.status === 404 && isTokenError)) && !originalRequest._retry) {
        originalRequest._retry = true

        // Clear localStorage + Redux
        localStorage.removeItem('access_token')
        dispatch(resetUser())
      }

      return Promise.reject(error)
    }
  )


  return (

    <div>
      <LoadingComponent isPending={isLoading}>
        <Router>
          <Routes>
            {routes.map((route) => {
              const Page = route.page
              const isCheckAuth = !route.isPrivate || user?.isAdmin
              const Layout = route.isShowHeader ? DefaultComponent : Fragment
              
              if (!isCheckAuth) {
                return null;
              }

              return (
                <Route key={route.path} path={route.path} element={
                  <Layout>
                    <Page />
                  </Layout>
                } />
              )
            })}
          </Routes>
        </Router>
      </LoadingComponent>
    </div>
  )
}

export default App

