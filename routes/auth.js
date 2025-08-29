const express = require('express');
const router = express.Router();
const User = require('../models/User');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const authenticateToken = require('../middlewares/checkLog');
const redirectIfAuthenticated = require('../middlewares/redirect');
const getUser = require('../middlewares/getUser');
const dotenv = require('dotenv').config()
const multer = require('multer')
const crypto = require('crypto');
const session = require('express-session');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const mongoose = require('mongoose');

// Pages

const path = require('path');
const Product = require('../models/Product');
const Order = require('../models/Order');

// Multer config for profilePic uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, 'public/images/user'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uniqueSuffix = Date.now() + '-' + crypto.randomBytes(6).toString('hex');
    cb(null, req.user.userId + '-profile-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage });

router.get('/',getUser, async (req, res) => {
console.log(req.user)
 const products = await Product.find().limit(6); 
 user = req.user
        if (!user) {
                user= null; // Or show an unauthorized page
          }
    res.render('index', { title: 'Home',user, products });
});
router.get('/search', getUser, async (req, res) => {
  const { q } = req.query;
  try {
    const regex = new RegExp(q, 'i'); 
    const products = await Product.find({ title: { $regex: regex }, isDeleted: false });

    res.render('search-results', {
      title: `Search results for "${q}"`,
      user: req.user,
      products,
      query: q
    });
  } catch (error) {
    console.error(error);
    req.flash('error', 'Search failed.');
    res.redirect('/');
  }
});

router.get('/register',redirectIfAuthenticated, (req, res) => {
    res.render('register', { title: 'Register',user:null  });
});

router.get('/login', redirectIfAuthenticated,(req, res) => {
    res.render('login', { title: 'Login',user:null });
});

// POST /register
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      req.flash('error', 'Email already exists.');
      return res.redirect('/register');
    }

    if (password.length < 6) {
      req.flash('error', 'Password must be at least 6 characters long.');
      return res.redirect('/register');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({
      name,
      email,
      password: hashedPassword,
      isMfaEnabled: false,
      mfaSecret: null
    });

    await newUser.save();

    req.flash('success', 'Account created successfully. Please login.');
    res.redirect('/login');
  } catch (error) {
    console.error(error);
    req.flash('error', 'An error occurred while registering.');
    res.redirect('/register');
  }
});

// POST /login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) {
      req.flash('error', 'Invalid email or password.');
      return res.redirect('/login');
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      req.flash('error', 'Invalid email or password.');
      return res.redirect('/login');
    }

    if (!user.isMfaEnabled) {
      // Force MFA setup
      req.session.tempUserId = user._id;
      return res.redirect('/user/mfa/setup');
    }

    // MFA already enabled – redirect to verification
    req.session.tempUserId = user._id;
    return res.redirect('/verify-mfa');
  } catch (error) {
    console.error(error);
    req.flash('error', 'An error occurred while logging in.');
    res.redirect('/login');
  }
});

// GET /dashboard

router.get(['/dashboard', '/user'], authenticateToken, async (req, res) => {
  try {
    const userId = req.user.userId;
    const user = await User.findById(userId);

    if (!user) {
      req.flash('error', 'User not found.');
      return res.redirect('/logout');
    }

    const [productCount, orderCount, revenueAgg, userCount] = await Promise.all([
      Product.countDocuments(),
      Order.countDocuments({ buyer: userId }),
      Order.aggregate([
        {
          $match: {
            buyer: user._id,
            status: { $in: ['completed', 'delivered', 'shipped'] }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      User.countDocuments()
    ]);

    const revenue = revenueAgg.length > 0 ? revenueAgg[0].total : 0;

    const recentOrders = await Order.find({ buyer: userId })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('product');

    const formattedOrders = recentOrders.map(order => ({
      _id: order._id,
      productName: order.product?.title || 'N/A',
      price: order.amount,
      status: order.status,
      date: order.createdAt.toISOString().split('T')[0]
    }));

    res.render('protected/dashboard', {
      title: 'Dashboard',
      user: req.user,
      productCount,
      orderCount,
      revenue,
      orders: formattedOrders,
      currentPath: req.path
    });

  } catch (error) {
    console.error(error);
    req.flash('error', 'Something went wrong.');
    res.redirect('/login');
  }
});


// GET: Profile Edit Form
router.get(['/user/profile/edit', '/admin/profile/edit'], authenticateToken, async (req, res) => {
  const user = await User.findById(req.user.userId);
  if (!user) {
    req.flash('error_msg', 'User not found.');
    return res.redirect('/login');
  }
  res.render('protected/profile-edit', { title: 'Edit Profile', user });
});

// POST: Update Profile
router.post(['/user/profile/edit', '/admin/profile/edit'], authenticateToken, upload.single('profilePic'), async (req, res) => {
  try {
    const { name, email } = req.body;

    const updateData = { name, email };
    if (req.file) {
      updateData.profilePic = '/images/user/' + req.file.filename;
    }

    await User.findByIdAndUpdate(req.user.userId, updateData, {
      new: true,
      runValidators: true
    });

    req.flash('success_msg', 'Profile updated successfully.');
    res.redirect('/user/profile');
  } catch (err) {
    console.error(err);
    req.flash('error_msg', 'Failed to update profile.');
    res.redirect('/user/profile/edit');
  }
});
router.get('/profile', authenticateToken, async (req, res) => {
  const user = await User.findById(req.user.userId);
  if (!user) {
    req.flash('error_msg', 'User not found.');
    return res.redirect('/login');
  }
  res.render('protected/profile', { title: 'Your Profile', user });
});

// GET /logout
router.get('/logout', (req, res) => {
    res.clearCookie('token');
    req.flash('success', 'You have logged out.');
    res.redirect('/login');
});

// GET /user/mfa/setup
router.get('/user/mfa/setup', getUser, async (req, res) => {
  const userId = req.session.tempUserId;
  console.log('MFA Setup - tempUserId:', userId);

  if (!userId) {
    req.flash('error', 'Session expired. Please log in again.');
    return res.redirect('/login');
  }

  const user = await User.findById(userId);
  if (!user) {
    req.flash('error', 'User not found. Please log in again.');
    return res.redirect('/login');
  }

  let secret;
  if (!user.mfaSecret) {
    secret = speakeasy.generateSecret({ name: `EcommerceApp (${user.email})` });
    user.mfaSecret = secret.base32;
    try {
      await user.save();
      console.log('MFA Secret saved:', user.mfaSecret);
    } catch (err) {
      console.error('Error saving MFA secret:', err);
      req.flash('error', 'Failed to save MFA setup. Please try again.');
      return res.redirect('/user/mfa/setup');
    }
  } else {
    secret = {
      base32: user.mfaSecret,
      otpauth_url: `otpauth://totp/EcommerceApp%20(${user.email})?secret=${user.mfaSecret}&issuer=EcommerceApp`,
    };
    console.log('Using Existing MFA Secret:', user.mfaSecret);
  }

  try {
    const qr = await qrcode.toDataURL(secret.otpauth_url);
    console.log('OTPAuth URL:', secret.otpauth_url);
    res.render('protected/mfa-setup', {
      title: 'MFA Setup',
      qr,
      mfaSecret: user.mfaSecret, // For testing only
      user: null,
    });
  } catch (err) {
    console.error('QR Code Generation Error:', err);
    req.flash('error', 'Failed to generate QR code. Please try again.');
    return res.redirect('/user/mfa/setup');
  }
});

// GET /verify-mfa
router.get('/verify-mfa', (req, res) => {
  res.render('protected/verify-mfa', { title: 'Verify MFA', user: null });
});

// POST /verify-mfa
router.post('/verify-mfa', async (req, res) => {
  const userId = req.session.tempUserId;
  const { token } = req.body;

  console.log('Verify MFA - tempUserId:', userId, 'Token:', token);

  if (!userId) {
    req.flash('error', 'Session expired. Please log in again.');
    return res.redirect('/login');
  }

  const user = await User.findById(userId);
  if (!user) {
    req.flash('error', 'User not found. Please log in again.');
    return res.redirect('/login');
  }

  if (!user.mfaSecret) {
    req.flash('error', 'MFA not configured. Please complete MFA setup first.');
    return res.redirect('/user/mfa/setup');
  }

  if (!token || !/^\d{6}$/.test(token)) {
    req.flash('error', 'Please enter a valid 6-digit MFA code.');
    return res.redirect('/verify-mfa');
  }

  console.log('Verifying with secret:', user.mfaSecret);

  const isValid = speakeasy.totp.verify({
    secret: user.mfaSecret,
    encoding: 'base32',
    token,
    window: 1,
  });

  console.log('MFA Verification Result:', isValid);

  if (!isValid) {
    req.flash('error', 'Invalid or expired MFA code. Please try again.');
    return res.redirect('/verify-mfa');
  }

  user.isMfaEnabled = true;

  try {
    await user.save();
    console.log('MFA enabled for user:', user._id);
  } catch (err) {
    console.error('Error saving MFA status:', err);
    req.flash('error', 'Failed to enable MFA. Please try again.');
    return res.redirect('/verify-mfa');
  }

  const jwtToken = jwt.sign(
    { userId: user._id, role: user.role },
    process.env.JWT_SECRET || 'your_jwt_secret',
    { expiresIn: '1h' }
  );

  res.cookie('token', jwtToken, { httpOnly: true });

  delete req.session.tempUserId;

  req.flash('success', 'MFA verified successfully.');
  return res.redirect(user.role === 'admin' ? '/admin/dashboard' : '/dashboard');
});

module.exports = router;
