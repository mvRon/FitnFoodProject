jest.mock('axios', () => ({
    __esModule: true,
    default: {
        post: jest.fn(),
        create: jest.fn(() => ({})),
    },
}));

import axios from 'axios';
import { refreshToken } from './UserService';

afterEach(() => {
    jest.clearAllMocks();
});

test('refresh sends the HttpOnly cookie without a refresh-token header', async () => {
    const responseData = { status: 'OK', access_token: 'new-access-token' };
    axios.post.mockResolvedValue({ data: responseData });

    await expect(refreshToken()).resolves.toEqual(responseData);

    expect(axios.post).toHaveBeenCalledWith(
        `${process.env.REACT_APP_API_URL_BACKEND}/user/refresh-token`,
        {},
        { withCredentials: true }
    );
});
